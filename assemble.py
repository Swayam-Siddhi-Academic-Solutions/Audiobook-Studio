#!/usr/bin/env python3
"""Combine exported chapter audio to a chaptered M4B using FFmpeg, no cloud services."""
import argparse, json, shutil, subprocess, tempfile
from pathlib import Path

def run(*args, **kwargs):
    return subprocess.run(list(map(str, args)), check=True, **kwargs)

def escape(s):
    return s.replace('\\','\\\\').replace('=','\\=').replace(';','\\;').replace('#','\\#').replace('\n',' ')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('chapters', nargs='+', type=Path, help='Audio files in book order')
    parser.add_argument('--title', default='Audiobook')
    parser.add_argument('--author', default='')
    parser.add_argument('-o','--output',type=Path,default=Path('audiobook.m4b'))
    args=parser.parse_args()
    if not shutil.which('ffmpeg') or not shutil.which('ffprobe'): parser.error('Install FFmpeg and FFprobe first.')
    if args.output.exists(): parser.error('Choose a new output name; existing files are never overwritten.')
    if any(not p.is_file() for p in args.chapters): parser.error('Every chapter must exist.')
    with tempfile.TemporaryDirectory(prefix='audiobook-') as temp:
        root=Path(temp);entries=[];meta=[';FFMETADATA1','title='+escape(args.title),'artist='+escape(args.author)];start=0
        for i,chapter in enumerate(args.chapters):
            out=root/f'{i:04}.wav'
            run('ffmpeg','-v','error','-nostdin','-i',chapter,'-vn','-ar','24000','-ac','1','-c:a','pcm_s16le',out)
            dur=float(json.loads(run('ffprobe','-v','error','-show_entries','format=duration','-of','json',out,capture_output=True,text=True).stdout)['format']['duration'])
            end=start+round(dur*1000)
            meta+=['[CHAPTER]','TIMEBASE=1/1000',f'START={start}',f'END={end}','title='+escape(chapter.stem)]
            entries.append("file '"+out.name+"'");start=end
        (root/'list.txt').write_text('\n'.join(entries)+'\n')
        (root/'meta.txt').write_text('\n'.join(meta)+'\n',encoding='utf-8')
        run('ffmpeg','-v','error','-nostdin','-f','concat','-safe','1','-i',root/'list.txt','-i',root/'meta.txt','-map','0:a','-map_metadata','1','-map_chapters','1','-c:a','aac','-b:a','96k','-movflags','+faststart',args.output.resolve())
    print(f'Exported {args.output}')
if __name__=='__main__':main()
