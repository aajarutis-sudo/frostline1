require('dotenv').config();
const { REST } = require('@discordjs/rest');
const { Routes } = require('discord-api-types/v10');
const { SlashCommandBuilder } = require('@discordjs/builders');

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID;

const commands = [
  new SlashCommandBuilder()
    .setName('expedition')
    .setDescription('Create an expedition announcement (staff only)')
    .setDMPermission(false)
    .addStringOption(o => o.setName('expedition_name').setDescription('Expedition name, e.g. PROJECT ICEFALL').setRequired(true))
    .addStringOption(o => o.setName('notice_type').setDescription('Notice headline, e.g. 25 MINUTE NOTICE').setRequired(false))
    .addStringOption(o => o.setName('route_name').setDescription('Route name, e.g. Base Route').setRequired(true))
    .addStringOption(o => o.setName('route_plan').setDescription('Route plan details, e.g. skip to Camp 2 and start summit push').setRequired(false))
    .addStringOption(o => o.setName('private_server_link').setDescription('Private server link').setRequired(true))
    .addIntegerOption(o => o.setName('max_capacity').setDescription('Max attendees').setRequired(true))
    .addStringOption(o => o.setName('date_time').setDescription('Event date/time in any parseable format, e.g. June 2 2026 20:00').setRequired(true))
    .addStringOption(o => o.setName('location').setDescription('Expedition location').setRequired(true))
    .addStringOption(o => o.setName('difficulty').setDescription('Expedition difficulty').setRequired(true)
      .addChoices(
        { name: 'Casual', value: 'Casual' },
        { name: 'Hardcore', value: 'Hardcore' },
        { name: 'Event', value: 'Event' }
      ))
    .addStringOption(o => o.setName('gear_requirements').setDescription('Gear requirements for the expedition').setRequired(true))
    .addStringOption(o => o.setName('category').setDescription('Expedition category').setRequired(true)
      .addChoices(
        { name: 'Casual', value: 'Casual' },
        { name: 'Hardcore', value: 'Hardcore' },
        { name: 'Event', value: 'Event' }
      )),
  new SlashCommandBuilder()
    .setName('expedition-list')
    .setDescription('Show signup and waitlist for an expedition')
    .setDMPermission(false)
    .addStringOption(o => o.setName('expedition_id').setDescription('Expedition ID to lookup').setRequired(true)),

  new SlashCommandBuilder()
    .setName('expedition-cancel')
    .setDescription('Cancel an expedition')
    .setDMPermission(false)
    .addStringOption(o => o.setName('expedition_id').setDescription('Expedition ID to cancel').setRequired(true)),

  new SlashCommandBuilder()
    .setName('expedition-kick')
    .setDescription('Remove a user from an expedition')
    .setDMPermission(false)
    .addStringOption(o => o.setName('expedition_id').setDescription('Expedition ID to modify').setRequired(true))
    .addUserOption(o => o.setName('user').setDescription('User to remove').setRequired(true)),
  new SlashCommandBuilder()
    .setName('expedition-summary')
    .setDescription('Post a daily expedition summary to the summary channel')
    .setDMPermission(false)
    .addStringOption(o => o.setName('date').setDescription('Date for summary (YYYY-MM-DD), defaults to yesterday').setRequired(false)),
  new SlashCommandBuilder()
    .setName('expedition-results')
    .setDescription('Post an expedition summit report to the summary channel')
    .setDMPermission(false)
    .addStringOption(o => o.setName('expedition_id').setDescription('Expedition ID to update').setRequired(true))
    .addIntegerOption(o => o.setName('top_count').setDescription('Number of attendees who reached the top').setRequired(true))
    .addStringOption(o => o.setName('image_url').setDescription('Optional summit image URL').setRequired(false))
].map(cmd => cmd.toJSON());

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
  try {
    console.log('Registering commands...');
    await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
    console.log('Commands registered.');
  } catch (err) {
    console.error(err);
  }
})();
