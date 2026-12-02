"use strict";
// assets for the producer e2e: a lead (intro hum + A-minor tune sung 3 semitones high), a harmony a third above the (corrected) lead, and a beat in A minor
const fs=require("fs"),path=require("path");
const P=__dirname+"/../";
const S=require(P+"synth-voice"),B=require(P+"synth-beat");
function wav(ch,sr){const n=ch[0].length,nc=ch.length,buf=Buffer.alloc(44+n*nc*2);buf.write("RIFF",0);buf.writeUInt32LE(36+n*nc*2,4);buf.write("WAVEfmt ",8);buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(nc,22);buf.writeUInt32LE(sr,24);buf.writeUInt32LE(sr*nc*2,28);buf.writeUInt16LE(nc*2,32);buf.writeUInt16LE(16,34);buf.write("data",36);buf.writeUInt32LE(n*nc*2,40);
 for(let i=0;i<n;i++)for(let c=0;c<nc;c++)buf.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(ch[c][i]*32767))),44+(i*nc+c)*2);return buf;}
const out=process.argv[2]||"/tmp/e2e_producer";fs.mkdirSync(out,{recursive:true});
const SR=44100;
const beat=B.render({bpm:100,pattern:"afroOffbeat",prog:"minor4",bars:12,seed:3});
const DEG=[0,2,3,5,7,5,3,2,0,3,7,12,10,7,5,3,0,2,3,5];
const V=(plan,seed,o)=>S.render(plan,Object.assign({seed,lpk:0.9,breath:0.06},o||{})).x;
function melody(root,shift,seed,ivs){const plan=[];let t=0.2;DEG.forEach((d,i)=>{const m=root+d+shift+(ivs?ivs[i%ivs.length]:0);plan.push({t0:t,dur:0.55,vowel:(i+(seed%3))%5,hz:(tt)=>S.midiHz(m+0.18*Math.sin(2*Math.PI*5.5*tt))});t+=0.62;});return V(plan,seed,{lpk:0.35});}
const rmsDb=(x)=>{let s=0,n=0;for(let i=0;i<x.length;i++){const v=x[i]*x[i];if(v>1e-8){s+=v;n++;}}return 10*Math.log10(s/Math.max(1,n)+1e-12);};
const gain=(x,db)=>{const k=Math.pow(10,db/20);return Float32Array.from(x,v=>v*k);};
const norm=(x,db)=>gain(x,db-rmsDb(x));

function lp1(x,hz,n){let y=Float32Array.from(x);const a=1-Math.exp(-2*Math.PI*hz/SR);for(let k=0;k<n;k++){let z=0;for(let i=0;i<y.length;i++){z+=a*(y[i]-z);y[i]=z;}}return y;}
const nt=(m,secs,seed,o,v)=>V([{t0:0.05,dur:secs,vowel:v||0,hz:(t)=>S.midiHz(m+0.2*Math.sin(2*Math.PI*5.5*t))}],seed,o);
const hum=norm(lp1(nt(55+3,2.4,2,{lpk:0.9,breath:0.02},2),800,3),-22);     // an intro hum, also 3 semitones high
const lead=melody(57,3,5);                                                  // the A minor tune sung 3 semitones high
const cat=(parts,gap)=>{const tot=parts.reduce((a,p)=>a+p.length+Math.round(gap*SR),0),y=new Float32Array(tot);let at=0;parts.forEach(p=>{y.set(p,at);at+=p.length+Math.round(gap*SR);});return y;};
const vocal=cat([hum,lead],0.45), introLen=(hum.length/SR)+0.45;
// the harmony: the same tune (already right), a third above, sung from where the tune starts
const harmCore=melody(57,0,7,[3,4,3,4,3,4,3,4,3,4]);
const harm=new Float32Array(Math.round(introLen*SR)+harmCore.length);harm.set(harmCore,Math.round(introLen*SR));
fs.writeFileSync(path.join(out,"vocal.wav"),wav([vocal],SR));
fs.writeFileSync(path.join(out,"harm.wav"),wav([gain(harm,-4)],SR));
fs.writeFileSync(path.join(out,"beat.wav"),wav(beat.channels,beat.sr));
console.log(JSON.stringify({out,vocalSec:(vocal.length/SR).toFixed(1),beatSec:(beat.channels[0].length/beat.sr).toFixed(1)}));
