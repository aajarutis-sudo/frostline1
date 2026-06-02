require('dotenv').config();
const { Client, GatewayIntentBits, Partials, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, Events, ChannelType } = require('discord.js');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');
const schedule = require('node-schedule');
const path = require('path');
const fs = require('fs');

const token = process.env.DISCORD_TOKEN;
const ANNOUNCE_CHANNEL_ID = process.env.ANNOUNCE_CHANNEL_ID;
const STAFF_CHANNEL_ID = process.env.STAFF_CHANNEL_ID;
const STAFF_LOG_CHANNEL_ID = process.env.STAFF_LOG_CHANNEL_ID;
const SUMMARY_CHANNEL_ID = process.env.SUMMARY_CHANNEL_ID;
const STAFF_ROLE_NAME = process.env.STAFF_ROLE_NAME || 'staff';

const client = new Client({ intents: [GatewayIntentBits.Guilds], partials: [Partials.Channel] });

const FOOTER_ICON_URL = process.env.FOOTER_ICON_URL || null;
const FOOTER_IMAGE_PATH = path.join(__dirname, 'assets', 'footer.png');
const FOOTER_IMAGE_NAME = 'footer.png';
const FOOTER_ATTACHMENT_AVAILABLE = !FOOTER_ICON_URL && fs.existsSync(FOOTER_IMAGE_PATH);

function footerFiles(){
  return FOOTER_ATTACHMENT_AVAILABLE ? [{ attachment: FOOTER_IMAGE_PATH, name: FOOTER_IMAGE_NAME }] : [];
}

function addFooter(embed, text){
  const footer = { text: text || process.env.REMINDER_FROM_NAME || 'Expedition Bot' };
  if(FOOTER_ICON_URL){
    footer.iconURL = FOOTER_ICON_URL;
  } else if(FOOTER_ATTACHMENT_AVAILABLE){
    footer.iconURL = `attachment://${FOOTER_IMAGE_NAME}`;
    embed.setThumbnail(`attachment://${FOOTER_IMAGE_NAME}`);
  }
  return embed.setFooter(footer);
}

async function sendDirectEmbed(user, title, description){
  const embed = addFooter(new EmbedBuilder()
    .setTitle(`FrostLine Expeditions • ${title}`)
    .setDescription(description)
    .setColor(0x5865F2), title);
  return user.send({content:`Hello <@${user.id}>,`, embeds:[embed], files: footerFiles()});
}

function colorForCategory(cat){
  const m = cat.toLowerCase();
  if(m.includes('casual')) return 0x57F287; // green
  if(m.includes('hardcore')) return 0xED4245; // red
  if(m.includes('event')) return 0x3B82F6; // blue
  return 0x5865F2;
}

function parseDateTimeISO(dateTime){
  if(!dateTime) return null;
  const parsed = new Date(dateTime);
  return isNaN(parsed) ? null : parsed;
}

function parseDateISO(dateString){
  if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dateString)) return null;
  const parsed = new Date(`${dateString}T00:00:00Z`);
  return isNaN(parsed) ? null : parsed;
}

function getWeeklyWindow(targetDate){
  const end = new Date(Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), targetDate.getUTCDate(), 23, 59, 59, 999));
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - 6);
  start.setUTCHours(0, 0, 0, 0);
  return { start, end };
}

function buildSummaryEmbed(targetDate, dailyExps, weeklyStats){
  const titleDate = targetDate.toISOString().slice(8,10) + '/' + targetDate.toISOString().slice(5,7) + '/' + targetDate.toISOString().slice(0,4);
  const lines = dailyExps.length ? dailyExps.map(exp => {
    const topCount = typeof exp.top_count === 'number' ? exp.top_count : 'Unknown';
    return `• **${exp.id}** • ${formatDiscordTimestamp(exp.date_time, 't')} • ${exp.location || 'No location'} • ${exp.category || 'None'} • ${exp.attendees?.length || 0} attended • Top: ${topCount}`;
  }).join('\n') : 'No expeditions on this date.';
  const embed = new EmbedBuilder()
    .setTitle(`FrostLine Expeditions • Summary — ${titleDate}`)
    .setDescription(`Daily expedition performance report for ${titleDate}`)
    .addFields(
      { name:'Daily Expeditions', value: lines, inline:false },
      { name:'Weekly Totals (last 7 days)', value:`Expeditions: ${weeklyStats.expeditionCount}\nUnique attendees: ${weeklyStats.uniqueAttendees}\nTotal signups: ${weeklyStats.totalSignups}`, inline:false }
    )
    .setColor(0x3B82F6);
  return addFooter(embed, 'Daily Expedition Summary');
}

function buildExpeditionReportEmbed(exp, imageUrl){
  const start = new Date(exp.date_time);
  const dateText = isNaN(start)
    ? 'Unknown date'
    : `${formatDiscordTimestamp(exp.date_time)}\n${formatDiscordTimestamp(exp.date_time,'R')}`;
  const attendeeCount = (exp.attendees || []).length;
  const category = exp.category || 'Event';
  const topCountText = typeof exp.top_count === 'number' ? `${exp.top_count}` : 'Pending';
  const embed = new EmbedBuilder()
    .setTitle('FrostLine Expeditions • Expedition Report')
    .setDescription(`Summit update for expedition ${exp.id}`)
    .addFields(
      { name:'Date & Time', value: dateText, inline:false },
      { name:'Location', value: exp.location || 'None', inline:true },
      { name:'Difficulty', value: exp.difficulty || 'None', inline:true },
      { name:'Category', value: category, inline:true },
      { name:'Attendees', value: `${attendeeCount}`, inline:true },
      { name:'Summit Count', value: topCountText, inline:true }
    )
    .setColor(colorForCategory(category));
  if(imageUrl) embed.setImage(imageUrl);
  return addFooter(embed, `Expedition Report: ${exp.id}`);
}

function formatDiscordTimestamp(isoString, format = 'F'){
  const date = new Date(isoString);
  if(isNaN(date)) return isoString;
  const unixTimestamp = Math.floor(date.getTime() / 1000);
  return `<t:${unixTimestamp}:${format}>`;
}

function isStaffMember(member){
  if(!member) return false;
  const roleName = STAFF_ROLE_NAME.toLowerCase();
  const hasRole = member.roles && member.roles.cache.some(r => r.name && (r.name.toLowerCase() === roleName || r.name.toLowerCase().includes(roleName)));
  return member.permissions?.has('ManageGuild') || hasRole;
}

function buildExpeditionEmbed(exp){
  const start = new Date(exp.date_time);
  const dateText = isNaN(start)
    ? 'Unknown date'
    : `${formatDiscordTimestamp(exp.date_time)}\n${formatDiscordTimestamp(exp.date_time, 'R')}`;
  const attendeeCount = (exp.attendees || []).length;
  const waitlistCount = (exp.waitlist || []).length;
  const category = exp.category || 'Event';
  const fields = [
    { name:'Date & Time', value: dateText, inline:false },
    { name:'Location', value: exp.location || 'None', inline:true },
    { name:'Difficulty', value: exp.difficulty || 'None', inline:true },
    { name:'Gear Requirements', value: exp.gear_requirements || 'None', inline:false },
    { name:'Category', value: category, inline:true },
    { name:'Current Signups', value: `${attendeeCount}/${exp.max_capacity}`, inline:true },
    { name:'Waitlist', value: `${waitlistCount}`, inline:true },
    { name:'Reached Top', value: typeof exp.top_count === 'number' ? `${exp.top_count}` : 'Unknown', inline:true }
  ];
  const notice = exp.notice_type || '25 MINUTE NOTICE';
  const expeditionHeading = exp.message || `Expedition ${exp.id}`;
  const routeText = exp.location || exp.route_name || 'main route';
  const planText = exp.route_plan || 'We’ll be skipping to Camp 2 and starting our summit push from there using ropes as a full team.';

  const embed = new EmbedBuilder()
    .setTitle(`❄️ ${expeditionHeading} — ${notice} ❄️`)
    .setDescription(
      `Climbers, our expedition begins in 25 minutes 🏔️\n\n` +
      `At ${formatDiscordTimestamp(exp.date_time, 't')} UTC, we will begin today’s ${expeditionHeading} climb on the ${routeText}.\n` +
      `${planText}\n\n` +
      `Make sure you’re prepared and ready to join the expedition on time.`
    )
    .addFields(
      { name:'Private Server', value: exp.private_server_link || 'Not provided', inline:false },
      ...fields
    )
    .setColor(colorForCategory(category));
  return addFooter(embed, `Expedition ID: ${exp.id}`);
}

async function updateAnnouncementMessage(exp){
  try{
    const ch = await client.channels.fetch(exp.announce_channel_id).catch(()=>null);
    if(!ch || !ch.isTextBased?.()) return;
    const m = await ch.messages.fetch(exp.message_id).catch(()=>null);
    if(!m) return;
    const embed = buildExpeditionEmbed(exp);
    const components = exp.cancelled ? [] : [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`join_${exp.id}`).setLabel('✅ Join Expedition').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`leave_${exp.id}`).setLabel('❌ Leave Expedition').setStyle(ButtonStyle.Secondary)
      )
    ];
    await m.edit({ embeds:[embed], components });
  }catch(e){ console.warn('Failed to update announcement message for', exp.id, e); }
}

async function logStaffAction(message){
  if(!STAFF_LOG_CHANNEL_ID) return;
  const logChannel = await client.channels.fetch(STAFF_LOG_CHANNEL_ID).catch(()=>null);
  if(!logChannel || !logChannel.isTextBased?.()) return;
  await logChannel.send(message).catch(()=>null);
}

async function updateStaffDashboard(exp){
  if(!STAFF_CHANNEL_ID) return;
  const channel = await client.channels.fetch(STAFF_CHANNEL_ID).catch(()=>null);
  if(!channel || !channel.isTextBased?.()) return;
  const status = exp.cancelled ? 'Cancelled' : new Date(exp.date_time) <= new Date() ? 'Expired' : 'Open';
  const embed = new EmbedBuilder()
    .setTitle(`FrostLine Expeditions • Staff Dashboard • ${exp.id}`)
    .setDescription(`Live signup and waitlist status for expedition ${exp.id}`)
    .addFields(
      { name:'Status', value: status, inline:true },
      { name:'Signed Up', value:`${(exp.attendees||[]).length}/${exp.max_capacity}`, inline:true },
      { name:'Waitlist', value:`${(exp.waitlist||[]).length}`, inline:true },
      { name:'Location', value: exp.location || 'None', inline:true },
      { name:'Difficulty', value: exp.difficulty || 'None', inline:true },
      { name:'Category', value: exp.category || 'None', inline:true },
      { name:'Attendees', value: (exp.attendees||[]).map(uid => `<@${uid}>`).join(', ') || 'None', inline:false },
      { name:'Waitlist', value: (exp.waitlist||[]).map(uid => `<@${uid}>`).join(', ') || 'None', inline:false }
    )
    .setColor(colorForCategory(exp.category || 'Event'));
  if(exp.staff_dashboard_message_id){
    try{
      const msg = await channel.messages.fetch(exp.staff_dashboard_message_id).catch(()=>null);
      if(msg){
        await msg.edit({embeds:[embed]});
        return;
      }
      exp.staff_dashboard_message_id = null;
    }catch(e){
      exp.staff_dashboard_message_id = null;
    }
  }
  try{
    const newMsg = await channel.send({embeds:[embed]});
    exp.staff_dashboard_message_id = newMsg.id;
    db.save(exp);
  }catch(e){ console.warn('Failed to create staff dashboard message for', exp.id, e); }
}

function getNextExpeditionNumber(start){
  const count = db.all().filter(exp => {
    const expDate = new Date(exp.date_time);
    return !isNaN(expDate) && expDate.toISOString().slice(0,10) === start.toISOString().slice(0,10);
  }).length;
  return count + 1;
}

function makeExpeditionId(start){
  const dd = start.toISOString().slice(8,10);
  const mm = start.toISOString().slice(5,7);
  const seq = getNextExpeditionNumber(start);
  return `${dd}/${mm}/${seq}`;
}

async function createVoiceChannelForExpedition(exp){
  const announceChannel = await client.channels.fetch(exp.announce_channel_id).catch(()=>null);
  if(!announceChannel || !announceChannel.guild) return null;
  try{
    let voiceChannel = exp.voice_channel_id ? announceChannel.guild.channels.cache.get(exp.voice_channel_id) : null;
    if(!voiceChannel){
      const channelName = `${new Date(exp.date_time).toISOString().slice(11,16)} Expedition`;
      voiceChannel = await announceChannel.guild.channels.create({
        name: channelName,
        type: ChannelType.GuildVoice,
        reason: `Voice channel for expedition ${exp.id}`
      });
      if(voiceChannel){
        exp.voice_channel_id = voiceChannel.id;
        db.save(exp);
      }
    }
    if(voiceChannel){
      const invite = await voiceChannel.createInvite({ maxAge: 3600, maxUses: 0, unique: true, reason: `Expedition voice invite for ${exp.id}` }).catch(()=>null);
      return invite?.url || null;
    }
  }catch(e){
    console.warn('Failed to create voice channel for expedition', exp.id, e);
  }
  return null;
}

async function sendSignupDM(user, exp){
  const embed = addFooter(new EmbedBuilder()
    .setTitle('FrostLine Expeditions • Signup Confirmed')
    .setDescription(`You've signed up for expedition ${exp.id}. Here is your private server link:`)
    .addFields(
      { name:'Private Server Link', value: exp.private_server_link, inline:false }
    )
    .setColor(colorForCategory(exp.category || 'Event')),
    `Expedition ID: ${exp.id}`
  );
  const optOutButton = new ButtonBuilder()
    .setCustomId(`optout_${exp.id}`)
    .setLabel('Disable reminders')
    .setStyle(ButtonStyle.Secondary);
  const row = new ActionRowBuilder().addComponents(optOutButton);
  await user.send({content:`Hello <@${user.id}>,`, embeds:[embed], components:[row], files: footerFiles() });
}

async function deleteExpeditionVoiceChannel(expId){
  const exp = db.get(expId);
  if(!exp || !exp.voice_channel_id) return;
  const announceChannel = await client.channels.fetch(exp.announce_channel_id).catch(()=>null);
  if(!announceChannel || !announceChannel.guild) return;
  const voiceChannel = announceChannel.guild.channels.cache.get(exp.voice_channel_id);
  if(!voiceChannel) return;
  try{
    await voiceChannel.delete(`Auto-delete expedition voice channel for ${exp.id}`);
    exp.voice_channel_id = null;
    db.save(exp);
  }catch(e){
    console.warn('Failed to delete expedition voice channel', exp.id, e);
  }
}

function saveExpedition(exp){
  db.save(exp);
  // schedule reminders and cleanup
  try{
    const start = new Date(exp.date_time);
    if(isNaN(start)) return;
    const now = new Date();
    const t24 = new Date(start.getTime() - 24*60*60*1000);
    const t1 = new Date(start.getTime() - 60*60*1000);
    const t50 = new Date(start.getTime() - 50*60*1000);
    const t10 = new Date(start.getTime() - 10*60*1000);
    const tDelete = new Date(start.getTime() + 2*60*60*1000);
    if(t24 > now) schedule.scheduleJob(t24, ()=>sendReminder(exp.id, '24 hours'));
    if(t1 > now) schedule.scheduleJob(t1, ()=>sendReminder(exp.id, '1 hour'));
    if(t50 > now) schedule.scheduleJob(t50, ()=>sendReminder(exp.id, '50 minutes'));
    if(t10 > now) schedule.scheduleJob(t10, ()=>sendReminder(exp.id, '10 minutes'));
    if(tDelete > now) schedule.scheduleJob(tDelete, ()=>deleteExpeditionVoiceChannel(exp.id));
  }catch(e){console.error(e);}
}

async function sendReminder(expId, label){
  const exp = db.get(expId);
  if(!exp) return;
  const channel = await client.channels.fetch(exp.announce_channel_id).catch(()=>null);
  if(channel){
    const reminderEmbed = addFooter(new EmbedBuilder()
      .setTitle(`🔔 Reminder (${label})`)
      .setDescription(`Expedition **${exp.id}** starts at ${formatDiscordTimestamp(exp.date_time)}`)
      .setColor(0x5865F2), `Reminder: ${exp.id}`);
    channel.send({content:'@here', embeds:[reminderEmbed], files: footerFiles()}).catch(()=>null);
  }

  let voiceInviteUrl = null;
  if(label === '10 minutes'){
    const announceChannel = await client.channels.fetch(exp.announce_channel_id).catch(()=>null);
    if(announceChannel && announceChannel.guild){
      try{
        let voiceChannel = exp.voice_channel_id ? announceChannel.guild.channels.cache.get(exp.voice_channel_id) : null;
        if(!voiceChannel){
          const channelName = `${new Date(exp.date_time).toISOString().slice(11,16)} Expedition`;
          voiceChannel = await announceChannel.guild.channels.create({
            name: channelName,
            type: ChannelType.GuildVoice,
            reason: `Voice channel for expedition ${exp.id}`
          });
          if(voiceChannel){
            exp.voice_channel_id = voiceChannel.id;
            db.save(exp);
          }
        }
        if(voiceChannel){
          const invite = await voiceChannel.createInvite({ maxAge: 3600, maxUses: 0, unique: true, reason: `Expedition voice invite for ${exp.id}` }).catch(()=>null);
          voiceInviteUrl = invite?.url || null;
        }
      }catch(e){
        console.warn('Failed to create voice channel for expedition', exp.id, e);
      }
    }
  }

  for(const id of exp.attendees||[]){
    try{
      const user = await client.users.fetch(id);
      if(exp.reminders_opt_out && exp.reminders_opt_out.includes(id)) continue;
      if(label === '50 minutes'){
        await sendDirectEmbed(user, 'Private Server Link', `The expedition ${exp.id} starts in 50 minutes. Here is the private server link: ${exp.private_server_link}`);
      } else if(label === '10 minutes'){
        const description = voiceInviteUrl
          ? `The expedition ${exp.id} starts in 10 minutes. Join the dedicated voice channel here: ${voiceInviteUrl}`
          : `The expedition ${exp.id} starts in 10 minutes. A voice channel was requested, but I could not create the invite. Please ask staff for the voice channel link.`;
        await sendDirectEmbed(user, 'Expedition Voice Channel', description);
      } else {
        await sendDirectEmbed(user, 'Expedition Reminder', `Reminder: The expedition (${exp.id}) starts at ${formatDiscordTimestamp(exp.date_time)}.`);
      }
    }catch(e){console.warn('DM failed for', id);}
  }
}

client.once('ready', ()=>{
  console.log(`Ready as ${client.user.tag}`);
  console.log(`Announce channel ID: ${ANNOUNCE_CHANNEL_ID}`);
  console.log(`Staff channel ID: ${STAFF_CHANNEL_ID}`);
  console.log(`Staff log channel ID: ${STAFF_LOG_CHANNEL_ID}`);
  // reschedule existing reminders
  const exps = db.all();
  for(const e of exps) saveExpedition(e);
});

if(!token){
  console.error('Missing DISCORD_TOKEN in .env. Copy .env.example to .env and add your bot token.');
  process.exit(1);
}

if(!ANNOUNCE_CHANNEL_ID || !STAFF_CHANNEL_ID || !STAFF_LOG_CHANNEL_ID){
  console.warn('Warning: One or more channel IDs are missing in .env. Commands may not function correctly.');
}

client.on(Events.InteractionCreate, async interaction =>{
  console.log('Interaction received:', interaction.type, interaction.isChatInputCommand() ? interaction.commandName : interaction.isButton() ? interaction.customId : 'unknown', 'from', interaction.user?.tag, 'channel', interaction.channelId || 'DM');
  if(interaction.isChatInputCommand()){
    const name = interaction.commandName;
    const member = interaction.member;
    const isStaff = isStaffMember(member);
    if(!isStaff){
      await interaction.reply({flags:64, content:'You must be staff to use this command.'});
      return;
    }

    if(name === 'expedition'){
      if(interaction.channelId !== ANNOUNCE_CHANNEL_ID){
        await interaction.reply({flags:64, content:'This command can only be used in the designated announcement channel.'});
        return;
      }
      const expeditionName = interaction.options.getString('expedition_name');
      const noticeType = interaction.options.getString('notice_type') || '25 MINUTE NOTICE';
      const routeName = interaction.options.getString('route_name');
      const routePlan = interaction.options.getString('route_plan') || 'We’ll be skipping to Camp 2 and starting our summit push from there using ropes as a full team.';
      const link = interaction.options.getString('private_server_link');
      const max = interaction.options.getInteger('max_capacity');
      const date_time = interaction.options.getString('date_time');
      const location = interaction.options.getString('location');
      const difficulty = interaction.options.getString('difficulty');
      const gear_requirements = interaction.options.getString('gear_requirements');
      const category = interaction.options.getString('category');

      const start = parseDateTimeISO(date_time);
      if(!start){
        await interaction.reply({flags: 64, content:'Please provide a valid date and time in any parseable format.'});
        return;
      }

      const id = makeExpeditionId(start);
      const exp = {
        id,
        message: expeditionName,
        notice_type: noticeType,
        route_name: routeName,
        route_plan: routePlan,
        private_server_link: link,
        max_capacity: max,
        date_time: start.toISOString(),
        location,
        difficulty,
        gear_requirements,
        category,
        announce_channel_id: interaction.channelId,
        message_id: null,
        attendees: [],
        waitlist: [],
        reminders_opt_out: [],
        created_by: interaction.user.id,
        cancelled: false,
        created_at: new Date().toISOString(),
        voice_channel_id: null,
        staff_dashboard_message_id: null
      };

      const embed = buildExpeditionEmbed(exp);
      const components = [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`join_${exp.id}`).setLabel('✅ Join Expedition').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId(`leave_${exp.id}`).setLabel('❌ Leave Expedition').setStyle(ButtonStyle.Secondary)
        )
      ];

      const msg = await interaction.channel.send({embeds:[embed], components});
      exp.message_id = msg.id;
      saveExpedition(exp);
      await updateStaffDashboard(exp);
      logStaffAction(`Expedition created: ${id} by ${interaction.user.tag}`);

      await interaction.reply({flags:64, content:`Expedition created with ID ${id}`});
    }

    if(name === 'expedition-summary'){
      const dateOption = interaction.options.getString('date');
      let targetDate = dateOption ? parseDateISO(dateOption) : null;
      if(dateOption && !targetDate){
        return interaction.reply({flags:64, content:'Please provide a valid date in YYYY-MM-DD format.', ephemeral:true});
      }
      if(!targetDate){
        targetDate = new Date();
        targetDate.setUTCDate(targetDate.getUTCDate() - 1);
        targetDate.setUTCHours(0,0,0,0);
      }

      const targetDateKey = targetDate.toISOString().slice(0,10);
      const dailyExps = db.all().filter(exp => {
        const expDate = new Date(exp.date_time);
        return !isNaN(expDate) && expDate.toISOString().slice(0,10) === targetDateKey;
      });
      const { start, end } = getWeeklyWindow(targetDate);
      const weeklyExps = db.all().filter(exp => {
        const expDate = new Date(exp.date_time);
        return !isNaN(expDate) && expDate >= start && expDate <= end;
      });
      const uniqueAttendees = new Set();
      let totalSignups = 0;
      weeklyExps.forEach(exp => {
        (exp.attendees || []).forEach(uid => uniqueAttendees.add(uid));
        totalSignups += (exp.attendees || []).length;
      });
      const summaryEmbed = buildSummaryEmbed(targetDate, dailyExps, {
        expeditionCount: weeklyExps.length,
        uniqueAttendees: uniqueAttendees.size,
        totalSignups
      });
      const summaryChannel = SUMMARY_CHANNEL_ID ? await client.channels.fetch(SUMMARY_CHANNEL_ID).catch(()=>null) : null;
      if(summaryChannel && summaryChannel.isTextBased?.()){
        await summaryChannel.send({embeds:[summaryEmbed], files: footerFiles()}).catch(()=>null);
        return interaction.reply({flags:64, content:`Summary posted to <#${SUMMARY_CHANNEL_ID}>.`, ephemeral:true});
      }
      return interaction.reply({flags:64, content:'Summary channel is not configured or reachable. Here is the summary:', embeds:[summaryEmbed], files: footerFiles()});
    }

    if(name === 'expedition-list'){
      const id = interaction.options.getString('expedition_id');
      const exp = db.get(id);
      if(!exp) return interaction.reply({flags:64, content:'Expedition not found.'});
      const attendees = (exp.attendees || []).map(uid => `<@${uid}>`).join(', ') || 'None';
      const waitlist = (exp.waitlist || []).map(uid => `<@${uid}>`).join(', ') || 'None';
      await interaction.reply({content:`Attendees (${exp.attendees?.length||0}): ${attendees}\nWaitlist (${exp.waitlist?.length||0}): ${waitlist}`});
    }

    if(name === 'expedition-cancel'){
      const id = interaction.options.getString('expedition_id');
      const exp = db.get(id);
      if(!exp) return interaction.reply({flags:64, content:'Not found.'});
      exp.cancelled = true;
      db.save(exp);
      for(const uid of (exp.attendees||[]).concat(exp.waitlist||[])){
        try{ const u = await client.users.fetch(uid); await sendDirectEmbed(u, 'Expedition Cancelled', `Expedition ${id} has been cancelled.`); }catch(e){}
      }
      await updateAnnouncementMessage(exp);
      await updateStaffDashboard(exp);
      logStaffAction(`Expedition cancelled: ${id} by ${interaction.user.tag}`);
      await interaction.reply({flags:64, content:'Expedition cancelled.'});
    }

    if(name === 'expedition-kick'){
      const id = interaction.options.getString('expedition_id');
      const user = interaction.options.getUser('user');
      const exp = db.get(id);
      if(!exp) return interaction.reply({flags:64, content:'Not found.'});
      const idx = (exp.attendees||[]).indexOf(user.id);
      if(idx === -1) return interaction.reply({flags:64, content:'User not in attendees.'});
      exp.attendees.splice(idx,1);
      if(exp.waitlist && exp.waitlist.length>0){
        const promoted = exp.waitlist.shift();
        exp.attendees.push(promoted);
        try{ const u = await client.users.fetch(promoted); await sendDirectEmbed(u, 'Waitlist Promotion', `You've been promoted from the waitlist for expedition ${id}. Here is the private server link: ${exp.private_server_link}`); }catch(e){}
      }
      db.save(exp);
      await updateAnnouncementMessage(exp);
      await updateStaffDashboard(exp);
      if(user){
        try{ await sendDirectEmbed(user, 'Expedition Removal', `You've been removed from expedition ${id} by staff.`); }catch(e){}
      }
      logStaffAction(`Expedition kick: ${user.tag} removed from ${id} by ${interaction.user.tag}`);
      await interaction.reply({flags:64, content:'User removed.'});
    }

    if(name === 'expedition-results'){
      const id = interaction.options.getString('expedition_id');
      const topCount = interaction.options.getInteger('top_count');
      const imageUrl = interaction.options.getString('image_url');
      const exp = db.get(id);
      if(!exp) return interaction.reply({flags:64, content:'Expedition not found.'});
      exp.top_count = topCount;
      db.save(exp);
      await updateAnnouncementMessage(exp);
      await updateStaffDashboard(exp);
      const reportEmbed = buildExpeditionReportEmbed(exp, imageUrl);
      const summaryChannel = SUMMARY_CHANNEL_ID ? await client.channels.fetch(SUMMARY_CHANNEL_ID).catch(()=>null) : null;
      if(summaryChannel && summaryChannel.isTextBased?.()){
        await summaryChannel.send({embeds:[reportEmbed], files: footerFiles()}).catch(()=>null);
        await interaction.reply({flags:64, content:`Summit report posted to <#${SUMMARY_CHANNEL_ID}>.`, ephemeral:true});
      } else {
        await interaction.reply({flags:64, content:'Summary channel is not configured or reachable. Here is the report:', embeds:[reportEmbed], files: footerFiles(), ephemeral:true});
      }
      logStaffAction(`Expedition results posted: ${id} top count ${topCount} by ${interaction.user.tag}`);
    }

  } else if(interaction.isButton()){
    const customId = interaction.customId;
    const prefix = customId.split('_')[0];
    const id = customId.slice(prefix.length + 1);
    const exp = db.get(id);
    if(!exp) return interaction.reply({flags:64, content:'Expedition not found.', ephemeral:true});
    if(prefix === 'optout'){
      const uid = interaction.user.id;
      exp.reminders_opt_out = exp.reminders_opt_out || [];
      if(!exp.reminders_opt_out.includes(uid)){
        exp.reminders_opt_out.push(uid);
        db.save(exp);
      }
      return interaction.reply({flags:64, content:`Reminder DMs disabled for expedition ${exp.id}.`, ephemeral:true});
    }

    if(exp.cancelled) return interaction.reply({flags:64, content:'This expedition is cancelled.', ephemeral:true});
    const start = new Date(exp.date_time);
    if(isNaN(start) || start <= new Date()) return interaction.reply({flags:64, content:'This expedition has already started or expired.', ephemeral:true});

    const uid = interaction.user.id;
    if(prefix === 'leave'){
      const attendeeIndex = (exp.attendees || []).indexOf(uid);
      const waitlistIndex = (exp.waitlist || []).indexOf(uid);
      if(attendeeIndex === -1 && waitlistIndex === -1){
        return interaction.reply({flags:64, content:'You are not signed up or waitlisted for this expedition.', ephemeral:true});
      }
      if(attendeeIndex !== -1){
        exp.attendees.splice(attendeeIndex,1);
        let promoted = null;
        if(exp.waitlist && exp.waitlist.length>0){
          promoted = exp.waitlist.shift();
          exp.attendees.push(promoted);
          try{ const u = await client.users.fetch(promoted); await sendDirectEmbed(u, 'Waitlist Promotion', `You've been promoted from the waitlist for expedition ${exp.id}. Here is the private server link: ${exp.private_server_link}`); }catch(e){}
        }
        db.save(exp);
        await updateAnnouncementMessage(exp);
        await updateStaffDashboard(exp);
        logStaffAction(`Leave: ${interaction.user.tag} left ${exp.id}${promoted ? `; ${promoted} promoted from waitlist` : ''}`);
        return interaction.reply({flags:64, content:'You have left the expedition.', ephemeral:true});
      }
      exp.waitlist.splice(waitlistIndex,1);
      db.save(exp);
      await updateStaffDashboard(exp);
      logStaffAction(`Waitlist leave: ${interaction.user.tag} removed from ${exp.id} waitlist`);
      return interaction.reply({flags:64, content:'You have been removed from the waitlist.', ephemeral:true});
    }

    if(prefix === 'join'){
      if((exp.attendees||[]).includes(uid)){
        return interaction.reply({flags:64, content:'You are already signed up for this expedition. Use the Leave button if you want to exit.', ephemeral:true});
      }
      if((exp.waitlist||[]).includes(uid)){
        return interaction.reply({flags:64, content:'You are already on the waitlist for this expedition.', ephemeral:true});
      }
      if((exp.attendees||[]).length < exp.max_capacity){
        exp.attendees.push(uid);
        db.save(exp);
        let dmFailed = false;
        try{
          await sendSignupDM(interaction.user, exp);
        }catch(e){
          dmFailed = true;
          console.warn('Signup DM failed for', uid, exp.id, e);
        }
        await updateAnnouncementMessage(exp);
        await updateStaffDashboard(exp);
        logStaffAction(`Signup: ${interaction.user.tag} -> ${exp.id}`);
        if(dmFailed){
          return interaction.reply({flags:64, content:"You're signed up, but I couldn't DM you. Please enable DMs from server members.", ephemeral:true});
        }
        return interaction.reply({flags:64, content:"✅ You're in! Check your DMs.", ephemeral:true});
      }
      exp.waitlist = exp.waitlist || [];
      exp.waitlist.push(uid);
      db.save(exp);
      await updateStaffDashboard(exp);
      logStaffAction(`Waitlist: ${interaction.user.tag} -> ${exp.id}`);
      return interaction.reply({flags:64, content:'Expedition full — you have been added to the waitlist.', ephemeral:true});
    }

    return interaction.reply({flags:64, content:'Unknown button action.', ephemeral:true});
  }
});

client.login(token);
