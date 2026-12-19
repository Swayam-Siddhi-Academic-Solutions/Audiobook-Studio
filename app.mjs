import {RATE,VOICES,MOODS,parseBook,createChapter,newLine,castFor,detectMood,splitText,deliverySpeed,resample,wavBlob,mixClip,scoreAt} from './core.mjs';
const $=id=>document.getElementById(id), el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const opt=(value,name=value)=>{const o=el('option','',name);o.value=value;return o};
const select=(values,value,fn)=>{let s=el('select');for(const v of values)s.append(Array.isArray(v)?opt(v[0],v[1]):opt(v));s.value=value;s.onchange=()=>fn(s.value);return s};
const btn=(name,fn,cls='quiet')=>{const b=el('button',cls,name);b.onclick=fn;return b};
const number=(value,min,max,step,fn)=>{const x=el('input');x.type='number';Object.assign(x,{value,min,max,step});x.onchange=()=>{const n=Number(x.value);if(!Number.isFinite(n)){x.value=value;return}x.value=Math.min(max,Math.max(min,n));fn(Number(x.value))};return x};
let project={version:1,title:'Untitled audiobook',chapters:[],cast:{Narrator:{voice:'am_michael',speed:1}},defaultMood:'Auto',musicVolume:.14,duck:.45,assets:[]},selected=0,busy=false,cancelled=false;
let worker=null,workerReady=false,pending=null,nextId=0,playerURL=null;const outputUrls=[];
const current=()=>project.chapters[selected], status=(t,p)=>{$('status').textContent=t;if(p!==undefined)$('progress').value=p};
const autosave=()=>{try{localStorage.setItem('audiobook-studio-v1',JSON.stringify(project))}catch{}};
let dbPromise;
function db(){return dbPromise??=new Promise((resolve,reject)=>{const r=indexedDB.open('audiobook-studio',1);r.onupgradeneeded=()=>{r.result.createObjectStore('clips');r.result.createObjectStore('assets')};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function readStore(store,key){try{const d=await db();return await new Promise((ok,no)=>{const r=d.transaction(store).objectStore(store).get(key);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}catch{return undefined}}
async function writeStore(store,key,value){try{const d=await db();await new Promise((ok,no)=>{const t=d.transaction(store,'readwrite');t.objectStore(store).put(value,key);t.oncomplete=ok;t.onerror=()=>no(t.error);t.onabort=()=>no(t.error)})}catch(e){if(store==='assets')throw Error('Could not store audio in this browser: '+e.message)}}
function validate(p){
 if(!p||p.version!==1||!Array.isArray(p.chapters)||typeof p.title!=='string'||!p.cast||!Array.isArray(p.assets))throw Error('Not an Audiobook Studio v1 project.');
 for(const c of p.chapters){if(typeof c.title!=='string'||!Array.isArray(c.lines))throw Error('Invalid chapter');for(const l of c.lines){if(typeof l.text!=='string'||typeof l.speaker!=='string')throw Error('Invalid dialogue');if(!l.id)l.id=crypto.randomUUID();if(!Number.isFinite(l.pause))l.pause=.35;if(!Number.isFinite(l.gain))l.gain=1}}
 p.defaultMood=p.defaultMood??'Auto';p.musicVolume=Math.max(0,Math.min(.6,+p.musicVolume||0));p.duck=Math.max(0,Math.min(1,+p.duck||0));return p
}
try{const saved=localStorage.getItem('audiobook-studio-v1');if(saved)project=validate(JSON.parse(saved))}catch{}
function safeName(name){return name.trim().replace(/[^\p{L}\p{N} -]+/gu,'_').slice(0,90)||'audiobook'}
function download(blob,name){const a=el('a');a.download=name;a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}
function clearOutput(){for(const u of outputUrls)URL.revokeObjectURL(u);outputUrls.length=0;$('outputs').replaceChildren()}
function addOutput(blob,name){const u=URL.createObjectURL(blob);outputUrls.push(u);const a=el('a','',name);a.href=u;a.download=name;$('outputs').append(a)}
function play(blob){if(playerURL)URL.revokeObjectURL(playerURL);playerURL=URL.createObjectURL(blob);$('player').src=playerURL;$('player').hidden=false;$('player').play().catch(()=>{})}
function lock(flag){busy=flag;document.querySelectorAll('button, input, select, textarea').forEach(x=>{if(x.id!=='cancel')x.disabled=flag});$('cancel').disabled=!flag}
function check(){if(cancelled)throw Error('Cancelled. Completed voice clips are cached.')}
async function work(fn){if(busy)return;cancelled=false;lock(true);try{await fn()}catch(e){status(e.message||String(e),0)}finally{lock(false)}}
function stopWorker(reason){if(worker)worker.terminate();worker=null;workerReady=false;if(pending){clearTimeout(pending.timer);pending.reject(Error(reason));pending=null}}
function request(type,payload={}){
 check();if(!worker){worker=new Worker('./voice-worker.js',{type:'module'});worker.onerror=e=>stopWorker(e.message||'Voice worker failed');worker.onmessageerror=()=>stopWorker('Voice worker message error')}
 return new Promise((resolve,reject)=>{
  let id=++nextId;pending={reject,timer:setTimeout(()=>stopWorker(type==='init'?'Model download timed out. Check your internet connection.':'Voice synthesis timed out; shorten the segment.'),type==='init'?600000:180000)};
  worker.onmessage=({data:m})=>{if(m.id!==id)return;if(m.type==='progress'){status('Loading Kokoro • '+(m.file?.split('/').pop()||m.status||'')+' '+(Number.isFinite(m.progress)?Math.round(m.progress)+'%':''));return}
   clearTimeout(pending?.timer);pending=null;if(m.type==='error'){stopWorker(m.message);reject(Error(m.message))}else resolve(m)};
  worker.postMessage({id,type,...payload});
 });
}
async function synth(text,voice,speed){
 const chunks=splitText(text),pieces=[];
 for(const t of chunks){check();const key=JSON.stringify(['kokoro1-q8',voice,speed,t]);let clip=await readStore('clips',key);
  if(!(clip instanceof Float32Array)){if(!workerReady){await request('init');workerReady=true}const r=await request('generate',{text:t,voice,speed});clip=resample(r.audio,r.rate);await writeStore('clips',key,clip)}
  pieces.push(clip);
 }
 const n=pieces.reduce((s,p)=>s+p.length,0),a=new Float32Array(n);let offset=0;for(const p of pieces){a.set(p,offset);offset+=p.length}return a
}
async function audioAsset(id){
 const blob=await readStore('assets',id);if(!blob)throw Error('Soundtrack not found in this browser. Re-upload it before rendering.');
 const ctx=new AudioContext();
 try{const b=await ctx.decodeAudioData(await blob.arrayBuffer());const a=new Float32Array(b.length);for(let i=0;i<b.numberOfChannels;i++){const ch=b.getChannelData(i);for(let j=0;j<a.length;j++)a[j]+=ch[j]/b.numberOfChannels}return resample(a,b.sampleRate)}finally{await ctx.close()}
}
const assetMoodOptions=()=>[...MOODS,...project.assets.map(a=>['asset:'+a.id,'♫ '+a.name])];
function refresh(){
 project.cast=castFor(project.chapters,project.cast);
 $('bookTitle').value=project.title;$('bookStats').textContent=project.chapters.length+' chapters · '+project.chapters.reduce((s,c)=>s+c.lines.length,0)+' voice segments';
 $('chapters').replaceChildren();project.chapters.forEach((c,i)=>{const b=btn('',()=>{selected=i;refresh()},'chapter'+(selected===i?' active':''));b.append(el('span','',c.title),el('span','',String(c.lines.length)));$('chapters').append(b)});
 $('cast').replaceChildren();const used=new Set(['Narrator',...project.chapters.flatMap(c=>c.lines.map(l=>l.speaker))]);$('castCount').textContent=used.size;
 for(const name of used){const c=project.cast[name],row=el('div','castrow');row.append(el('strong','',name));const s=select(VOICES.map(v=>[v.id,v.name+' · '+v.group]),c.voice,v=>{c.voice=v;autosave()});row.append(s);const sp=el('div','speed','Speed');sp.append(number(c.speed??1,.7,1.3,.05,v=>{c.speed=v;autosave()}));row.append(sp,btn('▶ Preview voice',()=>work(async()=>{status('Generating voice preview…');const a=await synth('The story begins here. Listen closely, and imagine what comes next.',c.voice,c.speed??1);play(wavBlob([a]));status('Voice preview ready.',100)})));$('cast').append(row)}
 const ch=current();$('chapterTitle').value=ch?.title??'';$('chapterTitle').disabled=!ch;$('empty').hidden=!!ch;$('lines').replaceChildren();$('timeline').replaceChildren();
 if(ch){let scenes=[];for(let i=0;i<ch.lines.length;i++){const l=ch.lines[i];if(i===0||l.scene)scenes.push([]);scenes.at(-1).push(l)}scenes.forEach((ls,i)=>{const first=ls[0],m=resolveMood(first,ls);const b=btn((i+1)+' · '+(m.startsWith('asset:')?'Uploaded score':m),()=>document.getElementById('line-'+first.id)?.scrollIntoView({behavior:'smooth'}),'scene-block');b.style.flex=String(Math.max(1,ls.length));$('timeline').append(b)});
  for(const [i,l] of ch.lines.entries()){const row=el('div','line'+(i===0||l.scene?' scene':''));row.id='line-'+l.id;const left=el('div'),performance=el('div','controls'),sound=el('div','controls');
   const names=[...new Set([...used,l.speaker])];const speaker=select([...names,['__new__','+ New character']],l.speaker,v=>{if(v==='__new__'){const name=prompt('Character name');if(!name?.trim()){refresh();return}v=name.trim()}l.speaker=v;refresh();autosave()});
   const text=el('textarea');text.value=l.text;text.setAttribute('aria-label','Dialogue '+(i+1));text.oninput=()=>{l.text=text.value;autosave()};left.append(speaker,text);
   const tools=el('div','rowtools');tools.append(btn('▶ Preview',()=>work(async()=>{if(!l.text.trim())throw Error('Enter text first.');const a=await lineVoice(l);play(wavBlob([a]));status('Dialogue preview ready.',100)})),btn('↑',()=>{if(i>0){[ch.lines[i-1],ch.lines[i]]=[l,ch.lines[i-1]];refresh();autosave()}}),btn('↓',()=>{if(i<ch.lines.length-1){[ch.lines[i+1],ch.lines[i]]=[l,ch.lines[i+1]];refresh();autosave()}}),btn('+ Insert',()=>{ch.lines.splice(i+1,0,newLine(''));refresh();autosave()}),btn('Delete',()=>{ch.lines.splice(i,1);refresh();autosave()}));left.append(tools);
   performance.append(el('label','','Delivery (pace)'),select(['Natural','Soft','Urgent','Somber','Reflective','Bright'],l.delivery??'Natural',v=>{l.delivery=v;autosave()}),el('label','','Pause (sec)'),number(l.pause??.35,0,10,.1,v=>{l.pause=v;autosave()}),el('label','','Voice gain'),number(l.gain??1,.3,1.5,.05,v=>{l.gain=v;autosave()}));
   const cb=el('input');cb.type='checkbox';cb.checked=i===0||!!l.scene;cb.disabled=i===0;cb.onchange=()=>{l.scene=cb.checked;refresh();autosave()};const sl=el('label');sl.append(cb,document.createTextNode(' New scene'));sound.append(sl);if(i===0||l.scene)sound.append(select(assetMoodOptions(),l.mood??'Auto',v=>{l.mood=v;refresh();autosave()}));sound.append(el('label','','One-shot FX'),select(['None','Chime','Knock','Thunder','Footsteps'],l.sfx??'None',v=>{l.sfx=v;autosave()}));row.append(left,performance,sound);$('lines').append(row)
  }
 }
 $('defaultMood').replaceChildren(...assetMoodOptions().map(v=>Array.isArray(v)?opt(v[0],v[1]):opt(v)));$('defaultMood').value=project.defaultMood;
 $('musicVol').value=project.musicVolume*100;$('musicLabel').textContent=Math.round(project.musicVolume*100)+'%';$('duck').value=project.duck*100;$('duckLabel').textContent=Math.round(project.duck*100)+'%';
 $('musicList').replaceChildren();for(const a of project.assets){const d=el('div','asset',a.name);d.append(el('br'),btn('▶ Listen',()=>work(async()=>play(wavBlob([await audioAsset(a.id)])))));$('musicList').append(d)}
 autosave()
}
function resolveMood(l,ls){let mood=l.mood??'Auto';if(mood==='Auto')mood=project.defaultMood;if(mood==='Auto')mood=detectMood(ls.map(x=>x.text).join(' '));return mood}
async function lineVoice(l){const c=project.cast[l.speaker]??project.cast.Narrator;return synth(l.text,c.voice,Math.min(1.5,Math.max(.65,(c.speed??1)*deliverySpeed(l.delivery))))}
function loadScript(src,globalName){if(window[globalName])return Promise.resolve(window[globalName]);return new Promise((ok,no)=>{const s=el('script');s.src=src;s.onload=()=>window[globalName]?ok(window[globalName]):no(Error('Library unavailable'));s.onerror=()=>no(Error('Unable to download import/export library.'));document.head.append(s)})}
function docText(xml){const d=new DOMParser().parseFromString(xml,'text/html');d.querySelectorAll('script,style,nav').forEach(x=>x.remove());const blocks=[...d.querySelectorAll('h1,h2,h3,p,blockquote,li')].filter(e=>!e.querySelector('p,h1,h2,h3,li'));return blocks.length?blocks.map(x=>x.textContent.trim()).join('\n'):d.body.textContent}
async function importText(file){
 const ext=file.name.split('.').pop().toLowerCase();
 if(['txt','md'].includes(ext))return file.text();
 if(ext==='docx'){const lib=await loadScript('https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js','mammoth');return (await lib.extractRawText({arrayBuffer:await file.arrayBuffer()})).value}
 if(ext==='pdf'){const lib=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs');lib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs';const d=await lib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;let pages=[];for(let i=1;i<=d.numPages;i++){check();const page=await d.getPage(i),c=await page.getTextContent();pages.push(c.items.map(x=>x.str+(x.hasEOL?'\n':' ')).join(''))}return pages.join('\n')}
 if(ext==='epub'){const ziplib=await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js','JSZip'),z=await ziplib.loadAsync(await file.arrayBuffer());const xml=s=>new DOMParser().parseFromString(s,'application/xml');const container=xml(await z.file('META-INF/container.xml').async('string'));const opf=container.getElementsByTagNameNS('*','rootfile')[0].getAttribute('full-path'),d=xml(await z.file(opf).async('string'));const items=new Map([...d.getElementsByTagNameNS('*','item')].map(x=>[x.getAttribute('id'),x.getAttribute('href')]));const base=opf.includes('/')?opf.slice(0,opf.lastIndexOf('/')+1):'';let parts=[];for(const [i,ref] of [...d.getElementsByTagNameNS('*','itemref')].entries()){check();const href=items.get(ref.getAttribute('idref'));if(!href)continue;const path=decodeURIComponent(new URL(href,'https://local.invalid/'+base).pathname.slice(1));const f=z.file(path);if(!f)continue;const t=docText(await f.async('string'));if(t.trim())parts.push(/^(chapter|prologue|epilogue|part)\b/i.test(t.trim())?t:'Chapter '+(i+1)+'\n'+t)}return parts.join('\n')}
 throw Error('Unsupported format. Use TXT, MD, EPUB, DOCX or a text-based PDF.');
}
function setBook(text,title){const chapters=parseBook(text);if(!chapters.length)throw Error('No readable text. Scanned PDFs need OCR first.');project={...project,title,chapters,cast:castFor(chapters,{})};selected=0;clearOutput();refresh();status('Imported. Review dialogue attribution and scene boundaries before rendering.',0)}
async function mp3Blob(parts){
 const lib=await loadScript('https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js','lamejs'),enc=new lib.Mp3Encoder(1,RATE,96),out=[];
 for(const a of parts){check();const pcm=Int16Array.from(a,x=>Math.round(Math.max(-1,Math.min(1,x))*32767));for(let i=0;i<pcm.length;i+=1152){const b=enc.encodeBuffer(pcm.subarray(i,i+1152));if(b.length)out.push(new Uint8Array(b))}}const b=enc.flush();if(b.length)out.push(new Uint8Array(b));return new Blob(out,{type:'audio/mpeg'})
}
async function renderChapter(ch,n,total,format){
 if(!ch.lines.length)throw Error(ch.title+' is empty. Add text.');
 if(ch.lines.some(l=>!l.text.trim()))throw Error(ch.title+' contains blank lines. Fill or remove them.');
 const parts=[],groups=[];for(const [i,l] of ch.lines.entries()){if(i===0||l.scene)groups.push([]);groups.at(-1).push(l)}
 let done=0;const timeline=[];
 for(const ls of groups){
  check();const voices=[];const mood=resolveMood(ls[0],ls),asset=mood.startsWith('asset:')?await audioAsset(mood.slice(6)):null;
  for(const l of ls){check();status('Chapter '+n+'/'+total+' · voice '+(done+1)+'/'+ch.lines.length+' · '+l.speaker,Math.floor(100*done/ch.lines.length));voices.push(await lineVoice(l));done++}
  const duration=voices.reduce((s,a,i)=>s+a.length+Math.round(RATE*Math.min(10,Math.max(0,ls[i].pause??.35))),0);let pos=0;
  for(const [i,a] of voices.entries()){check();const l=ls[i];const mixed=mixClip(a,{pause:l.pause,mood,musicStart:pos,sceneLength:duration,musicVolume:project.musicVolume,asset,gain:l.gain,sfx:l.sfx,duck:project.duck});parts.push(mixed);pos+=mixed.length}
  timeline.push({mood,duration:duration/RATE})
 }
 check();status('Encoding '+ch.title+'…',98);const blob=format==='mp3'?await mp3Blob(parts):wavBlob(parts);addOutput(blob,String(n).padStart(2,'0')+'-'+safeName(ch.title)+'.'+format);play(blob);status(ch.title+' rendered · '+Math.round(parts.reduce((s,a)=>s+a.length,0)/RATE)+' seconds. Download below.',100);
}
$('bookTitle').oninput=()=>{project.title=$('bookTitle').value;autosave()};$('chapterTitle').oninput=()=>{if(current()){current().title=$('chapterTitle').value;$('chapters').children[selected].firstChild.textContent=current().title;autosave()}};
$('import').onclick=()=>$('bookFile').click();$('bookFile').onchange=()=>{const f=$('bookFile').files[0];if(f)work(async()=>{status('Reading '+f.name+'…');const t=await importText(f);setBook(t,f.name.replace(/\.[^.]+$/,''))}).finally(()=>{$('bookFile').value=''})};
$('parse').onclick=()=>{try{setBook($('pasteBook').value,project.title)}catch(e){status(e.message)}};
$('demo').onclick=()=>{if(project.chapters.length&&!confirm('Replace current script with the sample? Save your project first.'))return;setBook('Chapter 1 — The signal\nNarrator: Rain swept across the empty platform.\nMira: Did you hear that?\nArun: Just the wind.\n***\nNarrator: They followed the sound into the darkness.\nMira: Wait. There is a light ahead.\nArun: We finally made it.','The Signal')};
$('addChapter').onclick=()=>{project.chapters.push(createChapter('Chapter '+(project.chapters.length+1),[newLine('')]));selected=project.chapters.length-1;refresh()};$('addLine').onclick=()=>{if(!current())$('addChapter').click();else{current().lines.push(newLine(''));refresh()}};
$('save').onclick=()=>download(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),safeName(project.title)+'.audiobook.json');$('open').onclick=()=>$('projectFile').click();$('projectFile').onchange=()=>{const f=$('projectFile').files[0];if(f)work(async()=>{project=validate(JSON.parse(await f.text()));selected=0;clearOutput();refresh();status('Project opened. Assets are stored separately in this browser.')}).finally(()=>{$('projectFile').value=''})};
$('defaultMood').onchange=()=>{project.defaultMood=$('defaultMood').value;refresh()};$('musicVol').oninput=()=>{project.musicVolume=+$('musicVol').value/100;$('musicLabel').textContent=$('musicVol').value+'%';autosave()};$('duck').oninput=()=>{project.duck=+$('duck').value/100;$('duckLabel').textContent=$('duck').value+'%';autosave()};
$('uploadMusic').onclick=()=>$('musicFile').click();$('musicFile').onchange=()=>work(async()=>{for(const f of $('musicFile').files){check();const id=crypto.randomUUID();await writeStore('assets',id,f);project.assets.push({id,name:f.name})}refresh();status('Soundtracks available in scene score menus.')}).finally(()=>{$('musicFile').value=''});
$('scorePreview').onclick=()=>work(async()=>{let mood=project.defaultMood==='Auto'?'Calm':project.defaultMood;const a=mood.startsWith('asset:')?await audioAsset(mood.slice(6)):Float32Array.from({length:RATE*8},(_,i)=>scoreAt(mood,i/RATE)*2);play(wavBlob([a.subarray(0,RATE*8)]));status('Score preview ready.')});
$('cancel').onclick=()=>{cancelled=true;stopWorker('Cancelled. Completed voice clips are cached.');status('Cancelling…')};
$('render').onclick=()=>work(async()=>{if(!current())throw Error('Import a manuscript first.');await renderChapter(current(),selected+1,project.chapters.length,$('format').value)});
$('renderAll').onclick=()=>work(async()=>{if(!project.chapters.length)throw Error('Import a manuscript first.');clearOutput();for(const [i,c] of project.chapters.entries()){check();await renderChapter(c,i+1,project.chapters.length,$('format').value)}status('All chapters rendered. Download each audio file.',100)});
$('analyze').onclick=()=>work(async()=>{const ch=current(),model=$('ollamaModel').value.trim();if(!ch||!model)throw Error('Select a chapter and enter an installed Ollama model.');for(let start=0;start<ch.lines.length;start+=15){check();const slice=ch.lines.slice(start,start+15);status('Analyzing local dialogue '+(start+1)+' / '+ch.lines.length);const data=slice.map((l,i)=>({i,speaker:l.speaker,text:l.text}));const r=await fetch('http://127.0.0.1:11434/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,stream:false,format:'json',messages:[{role:'system',content:'Identify dialogue speakers based on the text. Return JSON object with rows array, each row has i and speaker. Preserve Narrator for narration. Use Unassigned if uncertain. Never rewrite text.'},{role:'user',content:JSON.stringify(data)}]})});if(!r.ok)throw Error('Ollama error '+r.status+'; check model and CORS setup.');const j=JSON.parse((await r.json()).message.content);for(const row of j.rows??[]){if(Number.isInteger(row.i)&&slice[row.i]&&typeof row.speaker==='string'&&row.speaker.trim()&&row.speaker.length<60)slice[row.i].speaker=row.speaker.trim()}autosave()}refresh();status('Local suggestions applied. Review each speaker before rendering.')});
refresh();
