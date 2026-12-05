'use strict';

const { EmbedBuilder } = require('discord.js');
const { toSmallCaps } = require('../utils/smallCaps');

/* ─────────────── Welcome card settings ─────────────── */

const BOT_NAME      = 'BADDIES BOT';  // shown in the footer as "<BOT_NAME> SYSTEM"
const SERVER_EMOJI  = '';         // optional emoji before the server name ('' = none)
const BULLET        = '▼';
const EMBED_COLOR   = 0x0b0b0f;   // near-black, matches the dark card
// Expired Discord links break silently in embeds, so this reuses the same
// always-valid GIF pool as +help instead of one hardcoded link.
function getBannerGif() {
  return require('../embeds/tokens/gifs').randomGif();
}

/* Converts plain letters to bold-italic sans (𝘼𝙨𝙩𝙧𝙖𝙡) for the stylised server name. */
function fancy(text) {
  return [...text].map((ch) => {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90)  return String.fromCodePoint(0x1D63C + (c - 65));
    if (c >= 97 && c <= 122) return String.fromCodePoint(0x1D656 + (c - 97));
    return ch;
  }).join('');
}

/** The server's own name (set automatically), styled, with the optional emoji. */
function serverTag(guild) {
  return [SERVER_EMOJI, fancy(guild.name || 'this server')].filter(Boolean).join(' ');
}

/**
 * Builds the welcome payload (content + embed) for a member.
 * Exported so the same card can be reused from a guildMemberAdd handler later.
 */
function buildWelcome(member, { invitedBy = 'Unknown', inviteCode = 'Unknown' } = {}) {
  const guild = member.guild;
  const user  = member.user ?? member;

  const description = [
    `### ${BULLET} **WELCOME TO ${serverTag(guild)}**`,
    `**${toSmallCaps('WELCOME')}** <@${user.id}>!`,
    '',
    `${BULLET} **Invited By:** ${invitedBy}`,
    `${BULLET} **Invite Code:** \`${inviteCode}\``,
    `${BULLET} **Member Count:** \`${guild.memberCount}\``,
    '',
    `${BULLET} **Make sure to read the rules and verify!**`,
  ].join('\n');

  const thumbnail = user.displayAvatarURL({ extension: 'png', size: 256 });

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR)
    .setDescription(description)
    .setThumbnail(thumbnail)
    .setFooter({
      text: `${BOT_NAME} SYSTEM • ${serverTag(guild)}`,
      iconURL: guild.iconURL({ extension: 'png', size: 64 }) ?? undefined,
    });

  const banner = getBannerGif();
  if (banner) embed.setImage(banner);

  return {
    content: `Welcome <@${user.id}>!`,
    embeds: [embed],
    allowedMentions: { users: [user.id] },
  };
}

async function execute(message, args) {
  let member = message.mentions.members?.first() ?? message.member;

  if (!message.mentions.members?.size && args[0] && /^\d{15,25}$/.test(args[0])) {
    member = await message.guild.members.fetch(args[0]).catch(() => message.member);
  }

  await message.channel.send(buildWelcome(member));
}

module.exports = { name: 'welcome', description: 'Send the welcome card', execute, buildWelcome };
