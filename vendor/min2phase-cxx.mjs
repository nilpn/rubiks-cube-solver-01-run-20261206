import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
const binary=gunzipSync(readFileSync(new URL('./min2phase-cxx.wasm.gz',import.meta.url)));
const module=new WebAssembly.Module(binary);
if(WebAssembly.Module.imports(module).length)throw Error('Unexpected WASM imports');
const wasm=new WebAssembly.Instance(module,{}).exports;
const encoder=new TextEncoder(),decoder=new TextDecoder();
let initialized=false, phaseOneInitialized=false;
export function initialize(){if(!initialized){wasm.initialize();initialized=true;}}
function setInput(facelets,exactPhaseOne){
 initialize();
 if(exactPhaseOne&&!phaseOneInitialized){wasm.initialize_phaseone();phaseOneInitialized=true;}
 new Uint8Array(wasm.memory.buffer,wasm.input_ptr(),54).set(encoder.encode(facelets));
}
function readResult(length){
 if(length<0)return{text:'Error 1',nodes:wasm.last_nodes()};
 return{text:decoder.decode(new Uint8Array(wasm.memory.buffer,wasm.output_ptr(),length)).trim(),nodes:wasm.last_nodes()};
}
export function solveBudget(facelets,maxDepth=21,nodes=2000000,targetLength=16,exactPhaseOne=true){
 setInput(facelets,exactPhaseOne);
 return readResult(wasm.solve_budget(maxDepth,nodes,targetLength,exactPhaseOne?1:0));
}
export function solveWithTail14(facelets,maxDepth,nodes){
 setInput(facelets,true);
 return readResult(wasm.solve_with_tail14(maxDepth,nodes));
}
export function solveWithTail(facelets,maxDepth,nodes){
 setInput(facelets,true);
 return readResult(wasm.solve_with_tail(maxDepth,nodes));
}
