import assert from 'node:assert/strict';
import { readdir,readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { unpackGlb } from '../src/packed-glb.mjs';
const root = new URL('../',import.meta.url), dir = new URL('src/models/',root);
const html=await readFile(new URL('index.html',root),'utf8');
const packs=[...html.matchAll(/data:application\/gzip;base64,[A-Za-z0-9+/]+={0,2}/g)].map(m=>m[0]);
const contents=await Promise.all((await readdir(dir)).filter(f=>f.endsWith('.glb')).map(f=>readFile(new URL(f,dir))));
assert.equal(packs.length,contents.length,'all source GLBs packed exactly once');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const expected=contents.map(hash).sort();
for(const forceFallback of [false,true]) {
 const rebuilt=await Promise.all(packs.map(p=>unpackGlb(p,forceFallback)));
 assert.deepEqual(rebuilt.map(b=>hash(Buffer.from(b))).sort(),expected,'GLB did not survive compression byte for byte');
}
console.log(JSON.stringify({models:packs.length,unchanged:true,verifiedNativeAndFallback:true,
 rawBytes:contents.reduce((s,b)=>s+b.length,0),
 compressedBytes:packs.reduce((s,p)=>s+Buffer.from(p.split(',')[1],'base64').length,0)}));
