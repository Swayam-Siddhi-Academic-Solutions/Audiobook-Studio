// Adapted from the user's ThumbSync Studio ScriptFilm worker; same Kokoro model.
let engine=null;
self.onmessage=async({data:m})=>{
  try{
    if(m.type==='init'){
      const lib=await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js');
      const wasm=lib.env?.backends?.onnx?.wasm;
      if(wasm){wasm.numThreads=1;wasm.proxy=false;}
      engine=await lib.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX',{
        dtype:'q8',device:'wasm',progress_callback:p=>self.postMessage({id:m.id,type:'progress',status:p.status,file:p.file,progress:p.progress})
      });
      self.postMessage({id:m.id,type:'done'});
    }else if(m.type==='generate'){
      if(!engine)throw Error('Voice model not initialized.');
      const raw=await engine.generate(m.text,{voice:m.voice,speed:m.speed??1});
      if(!raw.audio?.length)throw Error('Voice model returned no audio.');
      const audio=Float32Array.from(raw.audio);
      self.postMessage({id:m.id,type:'done',audio,rate:raw.sampling_rate||24000},[audio.buffer]);
    }else throw Error('Unknown voice request.');
  }catch(e){self.postMessage({id:m.id,type:'error',message:e?.message||String(e)});}
};
