import express from "express";
import http from "http";
import { Server } from "socket.io";
import { TikTokLiveConnection, WebcastEvent } from "tiktok-live-connector";

const app=express(), server=http.createServer(app), io=new Server(server);
app.use(express.json()); app.use(express.static("public"));
const PORT=process.env.PORT||3000, ADMIN_PIN=process.env.ADMIN_PIN||"123456";
let live=null, liveUser="", connected=false;
let auction={name:"TOKEN RARE",ob:100,kb:10,bin:1000,seconds:60,remaining:0,syarat:"Wajib komentar angka sesuai kelipatan KB.",active:false,ended:false,highest:0,winner:null,bids:[],endAt:0,antiSnipe:5,extraTime:10};
let timer=null;
const pub=()=>io.emit("state",{auction,connected,liveUser});
const clean=()=>{if(timer)clearInterval(timer);timer=null;};
function finish(reason="Waktu habis"){clean();auction.active=false;auction.ended=true;auction.remaining=0;pub();io.emit("notice",reason);}
function startClock(){
 clean(); auction.endAt=Date.now()+auction.remaining*1000;
 timer=setInterval(()=>{
  auction.remaining=Math.max(0,Math.ceil((auction.endAt-Date.now())/1000));
  io.emit("tick",auction.remaining);
  if(auction.remaining<=0)finish();
 },250);
}
function avatarUrl(user){
 const p=user?.profilePicture;
 if(typeof p==="string")return p;
 if(p?.url?.[0])return p.url[0];
 if(p?.urlList?.[0])return p.urlList[0];
 if(user?.avatarThumb?.urlList?.[0])return user.avatarThumb.urlList[0];
 return "";
}
function placeBid(user,raw,avatar=""){
 if(!auction.active||auction.ended)return;
 const amount=Number(String(raw).trim());
 if(!Number.isSafeInteger(amount)||amount<=0)return;
 const min=auction.highest===0?auction.ob:auction.highest+auction.kb;
 if(amount<min)return; // Angka bebas di atas minimum; boleh loncat, misalnya 6 lalu 10 atau 15.
 if(auction.bin>0 && amount>=auction.bin){
  const bid={user,avatar,amount:auction.bin,time:new Date().toISOString(),bin:true};
  auction.bids.unshift(bid);auction.highest=auction.bin;auction.winner={user,amount:auction.bin};
  io.emit("bid",bid);finish("BIN tercapai! Pemenang: @"+user);return;
 }
 const bid={user,avatar,amount,time:new Date().toISOString(),bin:false};
 auction.bids.unshift(bid);auction.highest=amount;
 auction.winner={user,amount};
 if(auction.antiSnipe>0 && auction.endAt-Date.now()<=auction.antiSnipe*1000){
  auction.endAt+=auction.extraTime*1000;
 }
 auction.remaining=Math.max(0,Math.ceil((auction.endAt-Date.now())/1000));
 io.emit("bid",bid);pub();
}
io.on("connection",s=>{
 s.emit("state",{auction,connected,liveUser});
 s.on("admin",pin=>s.emit("admin-result",pin===ADMIN_PIN));
 s.on("settings",({pin,settings})=>{
  if(pin!==ADMIN_PIN)return;
  if(auction.active)return s.emit("error-msg","Hentikan lelang sebelum mengubah pengaturan.");
  const ob=Number(settings.ob),kb=Number(settings.kb),bin=Number(settings.bin),seconds=Number(settings.seconds);
  if(!settings.name?.trim()||![ob,kb,seconds].every(Number.isSafeInteger)||ob<1||kb<1||seconds<5||!Number.isSafeInteger(bin)||bin<0|| (bin>0&&bin<=ob))return s.emit("error-msg","Periksa nilai OB, KB, BIN, dan timer.");
  Object.assign(auction,{name:settings.name.trim(),ob,kb,bin,seconds,syarat:String(settings.syarat||""),antiSnipe:Math.max(0,Number(settings.antiSnipe)||0),extraTime:Math.max(0,Number(settings.extraTime)||0)});
  auction.remaining=seconds;auction.highest=0;auction.winner=null;auction.bids=[];auction.ended=false;pub();
 });
 s.on("start",pin=>{if(pin!==ADMIN_PIN)return;if(auction.active)return;auction.active=true;auction.ended=false;auction.highest=0;auction.winner=null;auction.bids=[];auction.remaining=auction.seconds;startClock();pub();});
 s.on("stop",pin=>{if(pin!==ADMIN_PIN)return;finish("Lelang dihentikan admin.");});
 s.on("reset",pin=>{if(pin!==ADMIN_PIN)return;clean();auction.active=false;auction.ended=false;auction.highest=0;auction.winner=null;auction.bids=[];auction.remaining=auction.seconds;pub();});
 s.on("connect-live",async({pin,username})=>{
  if(pin!==ADMIN_PIN)return;
  try{
   if(live){await live.disconnect();live=null;}
   liveUser=String(username||"").replace(/^@/,"").trim();
   if(!/^[a-zA-Z0-9._]+$/.test(liveUser))throw new Error("Username TikTok tidak valid.");
   live=new TikTokLiveConnection(liveUser);
   live.on(WebcastEvent.CHAT,data=>{
    const comment=String(data.comment||"").trim();
    io.emit("comment",{user:data.user?.uniqueId||data.user?.nickname||"unknown",comment});
    if(/^\d+$/.test(comment))placeBid(data.user?.uniqueId||data.user?.nickname||"unknown",comment,avatarUrl(data.user));
   });
   live.on("disconnected",()=>{connected=false;pub();});
   await live.connect();connected=true;pub();
  }catch(e){connected=false;pub();s.emit("error-msg","Gagal konek LIVE: "+(e.message||"Periksa username dan pastikan akun sedang LIVE."));}
 });
 s.on("disconnect-live",async pin=>{if(pin!==ADMIN_PIN)return;if(live)await live.disconnect().catch(()=>{});live=null;connected=false;liveUser="";pub();});
});
server.listen(PORT,()=>console.log(`ALL TOKEN & REBAY berjalan di http://localhost:${PORT}`));