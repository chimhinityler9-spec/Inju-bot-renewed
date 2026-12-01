'use strict';

// +closeall — closes every open ticket at once (admins only).
// For each open ticket: DMs the person who opened it, posts a transcript
// (if a transcript channel is set), marks it closed in the database, then
// deletes the channel. Needs a "yes" confirmation first — it can't be undone.

const { PermissionFlagsBits, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const ui = require('../utils/ui');
const logger = require('../utils/logger');
const { cleanEmbed, kv } = require('../embeds/factories/clean');
const { icon } = require('../utils/iconMap');

let Ticket = null;
try { Ticket = require('../database/models/Ticket'); } catch (_) { Ticket = null; }
let mongoose = null;
try { mongoose = require('mongoose'); } catch (_) { mongoose = null; }
const dbOK = () => !!(mongoose && mongoose.connection && mongoose.connection.readyState === 1);

const TRANSCRIPT_CHANNEL_ID = process.env.TRANSCRIPT_CHANNEL_ID || '';
const EMBED_COLOR = 0x0b0b0f;
const DELAY_MS = 500; // paced to avoid Discord rate limits

/** Finds every open ticket channel: from the database if it's up, else by the "ticket-" name. */
async function findOpenTickets(guild) {
  if (Ticket && dbOK()) {
    const rows = await Ticket.find({ guildId: guild.id, status: 'open' }).catch(() => []);
    return rows.map((t) => ({ doc: t, channelId: t.channelId, userId: t.userId }));
  }
  const channels = guild.channels.cache.filter((c) => c.name?.startsWith('ticket-'));
  const me = guild.members.me?.id;
  return channels.map((c) => ({ doc: null, channelId: c.id, userId: _guessOwnerId(c, guild, me) }));
}

/** No database? Guess the ticket opener from the channel's own permission overwrites
 *  (every ticket channel grants its opener a personal View Channel override). */
function _guessOwnerId(channel, guild, botId) {
  const overwrite = channel.permissionOverwrites?.cache
    ?.filter((o) => o.type === 1 && o.id !== guild.roles.everyone.id && o.id !== botId)
    ?.first();
  return overwrite?.id || null;
}

async function sendTranscript(client, channel, ticketDoc, closerUser, messages) {
  if (!TRANSCRIPT_CHANNEL_ID) return;
  const transcriptCh = await client.channels.fetch(TRANSCRIPT_CHANNEL_ID).catch(() => null);
  if (!transcriptCh) return;

  const divider = '━'.repeat(54);
  const lines = messages.map((m) => `  [ ${m.timestamp.toISOString()} ]  ${m.author}\n  ${m.content}`);
  const fileText = [
    divider, '  TICKET TRANSCRIPT', divider, '',
    `  Channel   :  #${channel?.name || 'unknown'}`,
    `  Opened By :  ${ticketDoc?.userId ? `<@${ticketDoc.userId}>` : 'Unknown'}`,
    `  Closed By :  ${closerUser.tag} (ID: ${closerUser.id})`,
    `  Closed At :  ${new Date().toISOString()}`,
    `  Messages  :  ${messages.length}`, '',
    divider, '  CONVERSATION LOG', divider, '',
    ...(messages.length ? lines.flatMap((l) => [l, '']) : ['  (no messages recorded)']),
    divider, '  END OF TRANSCRIPT', divider,
  ].join('\n');

  const attachment = new AttachmentBuilder(Buffer.from(fileText, 'utf-8'), { name: `${channel?.name || 'ticket'}-transcript.txt` });
  await transcriptCh.send({
    embeds: [new EmbedBuilder().setColor(EMBED_COLOR).setTitle('Ticket Closed (Close All)').setDescription(`#${channel?.name || 'unknown'}`)],
    files: [attachment],
  }).catch((err) => logger.warn(`closeall transcript post failed: ${err.message}`));
}

async function dmTicketOwner(client, guild, userId, closerUser, channelName) {
  if (!userId) return false;
  try {
    const user = await client.users.fetch(userId);
    const embed = cleanEmbed({
      client,
      palette: 'ERROR',
      title: '🔒 Ticket Closed',
      description: 'Your ticket was closed. If you think it was a mistake, open a new one.',
      thumbnail: guild.iconURL?.({ size: 128 }) || require('../utils/iconMap').iconUrl('BTN_CLOSE'),
      fields: [
        kv('Server', [guild.name]),
        kv('Closed By', [closerUser.tag]),
        kv('Time', [`<t:${Math.floor(Date.now() / 1000)}:f>`]),
      ],
      moduleName: 'Tickets',
      gif: false,
      timestamp: new Date(),
    });
    await user.send({ embeds: [embed] });
    return true;
  } catch (_) {
    return false; // DMs closed, blocked the bot, left the server, etc.
  }
}

async function execute(message) {
  const member = message.member;
  if (!member?.permissions.has(PermissionFlagsBits.Administrator)) {
    return message.reply({ embeds: [ui.noPerm(message.client, 'Administrator')] });
  }

  const guild = message.guild;
  const tickets = await findOpenTickets(guild);

  if (!tickets.length) {
    return message.reply({ embeds: [ui.info(message.client, 'Close All Tickets', 'There are no open tickets right now.')] });
  }

  const confirmMsg = await message.reply({
    embeds: [ui.warning(message.client, 'Close All Tickets', `This closes and deletes **${tickets.length}** open ticket${tickets.length === 1 ? '' : 's'}, and DMs each opener. Reply **yes** within 30 seconds to confirm.`)],
  });

  try {
    const collected = await message.channel.awaitMessages({
      filter: (m) => m.author.id === message.author.id && m.content.trim().toLowerCase() === 'yes',
      max: 1,
      time: 30000,
    });
    if (!collected.size) return confirmMsg.edit({ embeds: [ui.error(message.client, 'Close All Tickets', 'Timed out — nothing was closed.')] });
  } catch (_) {
    return confirmMsg.edit({ embeds: [ui.error(message.client, 'Close All Tickets', 'Timed out — nothing was closed.')] });
  }

  const status = await message.channel.send({ embeds: [ui.info(message.client, 'Close All Tickets', `Closing ${tickets.length} ticket(s)…`)] });

  let closed = 0;
  let dmed = 0;
  let failed = 0;

  for (const t of tickets) {
    try {
      const channel = guild.channels.cache.get(t.channelId) || await guild.channels.fetch(t.channelId).catch(() => null);

      let msgs = [];
      if (channel) {
        const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => new Map());
        msgs = [...fetched.values()]
          .filter((m) => !m.system)
          .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
          .map((m) => ({ author: m.author?.tag || 'Unknown', content: m.content || '[embed/attachment]', timestamp: m.createdAt }));
      }

      const ownerId = t.userId || t.doc?.userId;
      if (await dmTicketOwner(message.client, guild, ownerId, message.author, channel?.name)) dmed++;

      await sendTranscript(message.client, channel, t.doc, message.author, msgs);

      if (t.doc) {
        t.doc.status = 'closed';
        t.doc.closedAt = new Date();
        t.doc.closedBy = message.author.id;
        t.doc.transcript = msgs;
        await t.doc.save().catch(() => {});
      } else if (Ticket && dbOK()) {
        await Ticket.updateOne({ channelId: t.channelId }, { $set: { status: 'closed', closedAt: new Date(), closedBy: message.author.id } }).catch(() => {});
      }

      if (channel) await channel.delete().catch((err) => logger.warn(`closeall: delete failed for ${t.channelId}: ${err.message}`));
      closed++;
    } catch (err) {
      failed++;
      logger.warn(`closeall: failed on ${t.channelId}: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, DELAY_MS));
  }

  await status.edit({
    embeds: [ui.success(
      message.client,
      'Close All Tickets Complete',
      `Closed **${closed}** ticket${closed === 1 ? '' : 's'}.\nDM delivered: **${dmed}**\nFailed: **${failed}**`,
    )],
  });
}

module.exports = { name: 'closeall', description: 'Close every open ticket, DMing each opener', execute };
