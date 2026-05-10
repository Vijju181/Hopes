require("dotenv").config();

const express = require("express");
const fs = require("fs");

const {
Client,
GatewayIntentBits,
EmbedBuilder,
ActionRowBuilder,
ButtonBuilder,
ButtonStyle
} = require("discord.js");

const {
joinVoiceChannel,
createAudioPlayer,
createAudioResource,
AudioPlayerStatus,
NoSubscriberBehavior
} = require("@discordjs/voice");

const play = require("play-dl");

const app = express();
const PORT = process.env.PORT || 5000;

app.get("/", (req,res)=>res.send("Bot Online"));

app.listen(PORT, ()=>console.log("Express running on", PORT));

const client = new Client({
 intents:[
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.GuildVoiceStates,
  GatewayIntentBits.MessageContent
 ]
});

let prefix = ".";

if(fs.existsSync("./prefix.json")){
 try{
  prefix = JSON.parse(fs.readFileSync("./prefix.json")).prefix || ".";
 }catch{}
}

function savePrefix(p){
 prefix = p;
 fs.writeFileSync("./prefix.json", JSON.stringify({prefix:p},null,2));
}

const queues = new Map();

async function playSong(message, query){

 const vc = message.member.voice.channel;

 if(!vc) return message.reply("❌ Join VC first");

 const connection = joinVoiceChannel({
  channelId: vc.id,
  guildId: vc.guild.id,
  adapterCreator: vc.guild.voiceAdapterCreator
 });

 const player = createAudioPlayer({
  behaviors:{
   noSubscriber: NoSubscriberBehavior.Play
  }
 });

 connection.subscribe(player);

 let url = query;

 if(!play.yt_validate(query)){
   const result = await play.search(query,{limit:1});
   if(!result.length) return message.reply("❌ Song not found");
   url = result[0].url;
 }

 const stream = await play.stream(url);

 const resource = createAudioResource(stream.stream,{
  inputType: stream.type
 });

 player.play(resource);

 queues.set(message.guild.id,{player,connection});

 const row = new ActionRowBuilder().addComponents(
  new ButtonBuilder()
   .setCustomId("pause")
   .setLabel("Pause")
   .setStyle(ButtonStyle.Secondary),

  new ButtonBuilder()
   .setCustomId("resume")
   .setLabel("Resume")
   .setStyle(ButtonStyle.Success),

  new ButtonBuilder()
   .setCustomId("stop")
   .setLabel("Stop")
   .setStyle(ButtonStyle.Danger)
 );

 const embed = new EmbedBuilder()
  .setColor("Blue")
  .setTitle("🎵 Now Playing")
  .setDescription(`**${query}**`)
  .addFields(
   {name:"Requested By",value:`${message.author}`,inline:true}
  );

 await message.reply({
  embeds:[embed],
  components:[row]
 });

 player.on(AudioPlayerStatus.Idle,()=>{
  connection.destroy();
 });

}

client.once("ready", async()=>{

 console.log(`${client.user.tag} online`);

 try{
  await client.application.commands.set([
   {
    name:"play",
    description:"Play song",
    options:[
     {
      name:"song",
      description:"Song",
      type:3,
      required:true
     }
    ]
   },
   {
    name:"help",
    description:"Help command"
   }
  ]);

  console.log("Slash commands registered");

 }catch(err){
  console.log(err);
 }

});

client.on("interactionCreate", async interaction=>{

 try{

  if(interaction.isButton()){

   const data = queues.get(interaction.guild.id);

   if(!data){
    return interaction.reply({
     content:"❌ Nothing playing",
     ephemeral:true
    });
   }

   if(interaction.customId==="pause"){
    data.player.pause();
    return interaction.reply({content:"⏸ Paused",ephemeral:true});
   }

   if(interaction.customId==="resume"){
    data.player.unpause();
    return interaction.reply({content:"▶ Resumed",ephemeral:true});
   }

   if(interaction.customId==="stop"){
    data.player.stop();
    data.connection.destroy();
    queues.delete(interaction.guild.id);
    return interaction.reply({content:"⏹ Stopped",ephemeral:true});
   }

  }

  if(interaction.isChatInputCommand()){

   if(interaction.commandName==="help"){
    return interaction.reply({
     embeds:[
      new EmbedBuilder()
      .setColor("Blue")
      .setTitle("Help")
      .setDescription(`
${prefix}play song
${prefix}prefix $
${prefix}vc mute @user
Mention bot + song
      `)
     ]
    });
   }

   if(interaction.commandName==="play"){
    const song = interaction.options.getString("song");
    await interaction.reply(`🎵 Loading **${song}**...`);
    return playSong(interaction, song);
   }

  }

 }catch(err){
  console.log(err);

  if(!interaction.replied){
   interaction.reply({
    content:"❌ Interaction failed safely",
    ephemeral:true
   }).catch(()=>{});
  }

 }

});

client.on("messageCreate", async message=>{

 if(message.author.bot) return;

 const mention1 = `<@${client.user.id}>`;
 const mention2 = `<@!${client.user.id}>`;

 if(message.content.startsWith(mention1) || message.content.startsWith(mention2)){

  const query = message.content
   .replace(mention1,"")
   .replace(mention2,"")
   .trim();

  if(query){
   return playSong(message, query);
  }

 }

 if(!message.content.startsWith(prefix)) return;

 const args = message.content.slice(prefix.length).trim().split(/ +/);
 const command = args.shift()?.toLowerCase();

 if(command==="prefix"){

  if(!message.member.permissions.has("Administrator")){
   return message.reply("❌ Admin only");
  }

  const newPrefix = args[0];

  if(!newPrefix) return message.reply("❌ Give prefix");

  savePrefix(newPrefix);

  return message.reply(`✅ Prefix changed to ${newPrefix}`);
 }

 if(command==="play"){
  const query = args.join(" ");
  if(!query) return message.reply("❌ Give song");
  return playSong(message, query);
 }

 if(command==="vc" || command==="voice"){

  const sub = args.shift()?.toLowerCase();
  const target = message.mentions.members.first();

  if(sub==="mute" && target){
   await target.voice.setMute(true).catch(()=>{});
   return message.reply(`🔇 Muted ${target.user.tag}`);
  }

  if(sub==="moveall"){

   const vcId = args[0];
   const targetVC = message.guild.channels.cache.get(vcId);

   if(!targetVC){
    return message.reply("❌ VC not found");
   }

   const source = message.member.voice.channel;

   if(!source){
    return message.reply("❌ Join VC first");
   }

   for(const [,m] of source.members){
    await m.voice.setChannel(targetVC).catch(()=>{});
   }

   return message.reply(`✅ Moved all users to ${targetVC.name}`);
  }

 }

});

client.login(process.env.DISCORD_TOKEN);


// ===== ADVANCED VC MODERATION =====

async function safeReply(message,text){
 try{
  return await message.reply(text);
 }catch{}
}

client.on("messageCreate", async (message)=>{

 if(message.author.bot) return;
 if(!message.content.startsWith(prefix)) return;

 const args = message.content.slice(prefix.length).trim().split(/ +/);
 const cmd = args.shift()?.toLowerCase();

 if(cmd !== "vc" && cmd !== "voice") return;

 const sub = args.shift()?.toLowerCase();

 const target = message.mentions.members.first();
 const userVC = message.member.voice.channel;

 if(!userVC){
  return safeReply(message,"❌ Join a VC first");
 }

 try{

  if(sub === "mute" && target){
   await target.voice.setMute(true).catch(()=>{});
   return safeReply(message,`🔇 Muted ${target.user.tag}`);
  }

  if(sub === "unmute" && target){
   await target.voice.setMute(false).catch(()=>{});
   return safeReply(message,`🔊 Unmuted ${target.user.tag}`);
  }

  if(sub === "deafen" && target){
   await target.voice.setDeaf(true).catch(()=>{});
   return safeReply(message,`🎧 Deafened ${target.user.tag}`);
  }

  if(sub === "undeafen" && target){
   await target.voice.setDeaf(false).catch(()=>{});
   return safeReply(message,`🎧 Undeafened ${target.user.tag}`);
  }

  if(sub === "muteall"){
   for(const [,m] of userVC.members){
    if(!m.user.bot){
     await m.voice.setMute(true).catch(()=>{});
    }
   }
   return safeReply(message,"🔇 Muted all users");
  }

  if(sub === "unmuteall"){
   for(const [,m] of userVC.members){
    if(!m.user.bot){
     await m.voice.setMute(false).catch(()=>{});
    }
   }
   return safeReply(message,"🔊 Unmuted all users");
  }

  if(sub === "deafenall"){
   for(const [,m] of userVC.members){
    if(!m.user.bot){
     await m.voice.setDeaf(true).catch(()=>{});
    }
   }
   return safeReply(message,"🎧 Deafened all users");
  }

  if(sub === "undeafenall"){
   for(const [,m] of userVC.members){
    if(!m.user.bot){
     await m.voice.setDeaf(false).catch(()=>{});
    }
   }
   return safeReply(message,"🎧 Undeafened all users");
  }

  if(sub === "moveall"){

   const channelId = args[0];

   if(!channelId){
    return safeReply(message,"❌ Give target VC ID");
   }

   const targetVC = message.guild.channels.cache.get(channelId);

   if(!targetVC){
    return safeReply(message,"❌ VC not found");
   }

   for(const [,m] of userVC.members){
    await m.voice.setChannel(targetVC).catch(()=>{});
   }

   return safeReply(message,`✅ Moved all users to ${targetVC.name}`);
  }

 }catch(err){
  console.log(err);
  return safeReply(message,"❌ VC command failed safely");
 }

});

// ===== END VC MODERATION =====

