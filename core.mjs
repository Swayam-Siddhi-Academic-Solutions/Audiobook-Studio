export const RATE=24000;
export const VOICES=[
 ['US female','af_heart af_alloy af_aoede af_bella af_jessica af_kore af_nicole af_nova af_river af_sarah af_sky'],
 ['US male','am_michael am_adam am_echo am_eric am_fenrir am_liam am_onyx am_puck am_santa'],
 ['UK female','bf_emma bf_alice bf_isabella bf_lily'],
 ['UK male','bm_george bm_daniel bm_fable bm_lewis']
].flatMap(([group,ids])=>ids.split(' ').map(id=>({id,group,name:id.slice(3).replace(/^./,c=>c.toUpperCase())})));
export const MOODS=['Silence','Auto','Calm','Mystery','Suspense','Emotional','Hopeful','Dramatic','Ocean','Rain'];
const uid=()=>globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+Math.random().toString(36).slice(2);
export function newLine(text='',speaker='Narrator'){return {id:uid(),speaker,text,delivery:'Natural',pause:.35,scene:false,mood:'Auto',sfx:'None',gain:1}}
export function createChapter(title='Chapter 1',lines=[]){return {id:uid(),title,lines}}
export function detectMood(s){
  const t=s.toLowerCase();
  if(/storm|thunder|scream|ran for|explod|terrified|panic|chase/.test(t))return 'Dramatic';
  if(/rain|drizzle|downpour/.test(t))return 'Rain';
  if(/ocean|waves|sea breeze|shore|tide|lighthouse/.test(t))return 'Ocean';
  if(/danger|afraid|suspense|heart pound|footsteps|darkness|shadow/.test(t))return 'Suspense';
  if(/secret|myster|whisper|strange|unknown|locked/.test(t))return 'Mystery';
  if(/cry|tears|grief|missed|heartbroken|goodbye|sorrow/.test(t))return 'Emotional';
  if(/hope|smil|sunrise|celebrat|victory|joy/.test(t))return 'Hopeful';
  return 'Calm';
}
const NAME="[A-Z][a-zA-Z'’-]+(?:\\s+[A-Z][a-zA-Z'’-]+)?";
const VERB="(?:said|asked|replied|whispered|shouted|murmured|answered|cried|exclaimed|called|added|remarked|said quietly)";
export function attribute(near){
 const after=new RegExp("^\\s*[,.;!?—–-]*\\s*("+NAME+")\\s+"+VERB+"\\b");
 const inverted=new RegExp("^\\s*[,.;!?—–-]*\\s*"+VERB+"\\s+("+NAME+")\\b");
 return near.match(after)?.[1]??near.match(inverted)?.[1]??null;
}
function parseParagraph(p){
 const direct=p.match(/^([\p{L}][\p{L}\p{M} .’'\-]{0,49}):\s+(.+)$/u);
 if(direct&&!/^chapter|^part|^section/i.test(direct[1]))return [newLine(direct[2],direct[1].trim())];
 const result=[];let pos=0;
 for(const q of p.matchAll(/“([^”]+)”|"([^"\n]+)"/g)){
   const pre=p.slice(pos,q.index);
   if(pre.trim())result.push(newLine(pre.trim()));
   const following=p.slice(q.index+q[0].length);
   const beforeMatch=pre.match(new RegExp("("+NAME+")\\s+"+VERB+"[^.!?]*[:,]\\s*$"));
   const speaker=attribute(following)??beforeMatch?.[1]??'Unassigned';
   result.push(newLine((q[1]??q[2]).trim(),speaker));
   pos=q.index+q[0].length;
 }
 const end=p.slice(pos);
 if(end.trim())result.push(newLine(end.trim()));
 return result;
}
export function parseBook(raw){
 const chapters=[];let title='Chapter 1',lines=[],newScene=true;
 const flush=()=>{if(lines.length)chapters.push(createChapter(title,lines));lines=[];newScene=true};
 for(const p0 of raw.replace(/\r\n?/g,'\n').split('\n')){
   const p=p0.trim();
   if(!p)continue;
   if(/^\s*(?:\*\s*){3,}$|^[-_=]{3,}$|^\s*#\s*Scene\b/i.test(p)){newScene=true;continue}
   if(/^(?:#{1,3}\s*)?(?:chapter|prologue|epilogue|part)\b.{0,100}$/i.test(p)&&p.length<110){flush();title=p.replace(/^#+\s*/,'');continue}
   for(const l of parseParagraph(p)){if(newScene){l.scene=true;newScene=false}lines.push(l)}
 }
 flush();return chapters;
}
export function castFor(chapters,existing={}){
 const cast={Narrator:{voice:'am_michael',speed:1},...existing};
 const pool=VOICES.map(v=>v.id).filter(id=>id!=='am_michael');
 for(const c of chapters)for(const l of c.lines){if(!Object.hasOwn(cast,l.speaker))Object.defineProperty(cast,l.speaker,{value:{voice:l.speaker==='Unassigned'?'af_heart':pool[(Object.keys(cast).length-1)%pool.length],speed:1},writable:true,enumerable:true,configurable:true})}
 return cast;
}
export function splitText(text,limit=65){
 const words=text.trim().split(/\s+/).filter(Boolean),parts=[];
 for(let i=0;i<words.length;){let j=Math.min(i+limit,words.length);if(j<words.length)for(let k=j-1;k>i+limit/2;k--)if(/[.!?;]$/.test(words[k])){j=k+1;break}parts.push(words.slice(i,j).join(' '));i=j}
 return parts;
}
export function deliverySpeed(delivery){return ({Natural:1,Soft:.86,Urgent:1.14,Somber:.85,Reflective:.92,Bright:1.08})[delivery]??1}
export function resample(a,from,to=RATE){if(from===to)return a;const b=new Float32Array(Math.ceil(a.length*to/from));for(let i=0;i<b.length;i++){const x=i*from/to,j=Math.floor(x),f=x-j;b[i]=(a[j]??0)*(1-f)+(a[Math.min(j+1,a.length-1)]??0)*f}return b}
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
export function wavBlob(parts,rate=RATE){
 const len=parts.reduce((s,a)=>s+a.length,0);
 if(len*2>0xffffffff-36)throw Error('WAV size exceeds 4 GB; export shorter chapters.');
 const header=new ArrayBuffer(44),v=new DataView(header),str=(i,s)=>[...s].forEach((c,j)=>v.setUint8(i+j,c.charCodeAt(0)));
 str(0,'RIFF');v.setUint32(4,36+len*2,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,len*2,true);
 return new Blob([header,...parts.map(a=>{const b=new Int16Array(a.length);for(let i=0;i<a.length;i++)b[i]=Math.round(clamp(a[i],-1,1)*32767);return b})],{type:'audio/wav'});
}
const tau=Math.PI*2, hz=n=>440*2**((n-69)/12);
const themes={Calm:[60,64,67,71],Mystery:[57,60,63,67],Suspense:[45,46,52,55],Emotional:[53,57,60,64],Hopeful:[60,65,69,72],Dramatic:[40,43,46,52]};
export function scoreAt(mood,t){
 if(mood==='Silence'||!mood)return 0;
 if(mood==='Rain'||mood==='Ocean'){
   const noise=Math.sin(t*18777+Math.sin(t*713)*5)+.5*Math.sin(t*4291+Math.cos(t*159)*6);
   const wash=mood==='Ocean'?.46+.36*Math.sin(t*tau/8):.7+.08*Math.sin(t*1.4);
   return (noise*.045+Math.sin(t*37)*.03)*wash;
 }
 const notes=themes[mood]??themes.Calm, beat=mood==='Dramatic'?.55:mood==='Suspense'?.8:1.6;
 const phase=(t%beat)/beat,n=notes[Math.floor(t/beat)%notes.length],f=hz(n),env=Math.sin(Math.PI*phase)**.6;
 const pad=notes.reduce((s,k,i)=>s+Math.sin(t*tau*hz(k-12)+i*.7),0)*.035;
 const bell=(Math.sin(t*tau*f)+.16*Math.sin(t*tau*f*2.01))*env*.12;
 return pad*(.7+.3*Math.sin(t/5))+bell;
}
export function sfxAt(effect,t){
 if(effect==='None')return 0;
 if(effect==='Chime')return .17*Math.sin(t*tau*660)*Math.exp(-t*4)+.07*Math.sin(t*tau*990)*Math.exp(-t*6);
 if(effect==='Knock')return .3*Math.sin(t*tau*105)*Math.exp(-t*22);
 if(effect==='Thunder')return .19*(Math.sin(t*71+Math.sin(t*230)*4)+Math.sin(t*111))*Math.exp(-t*1.8);
 if(effect==='Footsteps')return .18*Math.sin(t*tau*83)*Math.exp(-(t%.38)*25);
 return 0;
}
export function mixClip(speech,{pause=.35,mood='Calm',musicVolume=.14,musicStart=0,sceneLength=0,asset=null,gain=1,sfx='None',duck=.45}={}){
 const n=speech.length+Math.round(RATE*clamp(pause,0,10)),out=new Float32Array(n);
 for(let i=0;i<n;i++){
   const t=(musicStart+i)/RATE,sceneT=sceneLength/RATE,fade=Math.min(1,t/.75,Math.max(0,(sceneT-t)/.75));
   const music=asset?.length?asset[(musicStart+i)%asset.length]:scoreAt(mood,t);
   const speaking=i<speech.length;
   const voice=speaking?speech[i]*gain:0;
   const effect=i<RATE*1.8?sfxAt(sfx,i/RATE)*.35:0;
   out[i]=clamp(voice+music*musicVolume*Math.max(0,fade)*(speaking?duck:1)+effect,-.98,.98);
 }
 return out;
}
