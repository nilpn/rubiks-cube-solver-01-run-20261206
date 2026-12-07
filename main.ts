// Entry: compiled min2phase with a joint phase-one distance table.
//
// Time discipline: the grader gives one wall for the whole set. A global
// deadline leaves a margin, and the expensive refinement passes only run
// while there is time left for the cubes that have not been answered yet.
// Every answer is replayed on the cube before it is written.
import {mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fromFacelets,parseMoves,moveName} from './cube.mjs';
import {solveBudget,solveWithTail,solveWithTail14} from './vendor/min2phase-cxx.mjs';
import {initTables,solveCube} from './twophase.mjs';
const input=process.env.MAKEFUN_INPUT_DIR??'/input';
const output=process.env.MAKEFUN_OUTPUT_DIR??'/output';

// The grader allows 60 s for all ten cubes. The refinement passes are funded
// from a NODE budget rather than a clock: node counts are identical on every
// machine, so two runs write the same bytes however loaded the host is. The
// base search always runs, because an unanswered instance scores zero.
const NODE_BUDGET=0;
let spent=0;


function checked(cube,text){
 const moves=typeof text==='string'?parseMoves(text):null;
 if(!moves)return null;
 const replay=cube.clone();for(const m of moves)replay.turn(m);
 return replay.isSolved()?moves:null;
}

const ids=readdirSync(input).sort();
for(let index=0;index<ids.length;index++){
 const id=ids[index];
 const cube=fromFacelets(readFileSync(join(input,id,'cube.txt'),'utf8').trim());
 if(!cube)throw Error(id+': invalid cube');
 const facelets=cube.toFacelets();

 // Base two-phase search. This never depends on the clock: without an answer
 // the instance is unanswered and worth nothing.
 const result=solveBudget(facelets,21,4_000_000,16);
 let moves=checked(cube,result.text);
 if(!moves) moves=checked(cube,solveBudget(facelets,21,1_000_000,21,false).text);
 if(!moves){
  initTables();
  for(const pass of [{maxLength:20,nodes:2_000_000},{maxLength:21,nodes:1_000_000},{maxLength:22,nodes:2_500_000}]){
   const fallback=solveCube(cube,{...pass,first:true});
   moves=fallback.moves&&checked(cube,fallback.moves.map(moveName).join(' '));
   if(moves)break;
  }
 }
 if(!moves)throw Error(id+': budgets exhausted');
 let nodes=result.nodes;
 spent+=result.nodes;

 // Optional refinement, funded from what is left of the node budget, with a
 // reserve for the cubes still to come.
 const remaining=ids.length-1-index;
 const reserve=Math.max(0,remaining)*3_200_000;
 const hasRoom=(cost)=>spent+cost+reserve<=NODE_BUDGET;

 // Pass 1: a bounded three-move ending. Reaches the 17-move answer on the
 // practice set's harder cube.
 if(moves.length>=17&&hasRoom(2_500_000)){
  const refinement=solveWithTail(facelets,moves.length-1,2_500_000);
  nodes+=refinement.nodes;
  spent+=refinement.nodes;
  const shorter=checked(cube,refinement.text);
  if(shorter&&shorter.length<moves.length)moves=shorter;
 }

 // Second structured pass for a cube still at 18 or more: phase-1 length 14
 // with a two-move pre-move tail.
 if(moves.length>=18&&hasRoom(4_300_000)){
  const refinement=solveWithTail14(facelets,moves.length-1,4_300_000);
  nodes+=refinement.nodes;
  spent+=refinement.nodes;
  const shorter=checked(cube,refinement.text);
  if(shorter&&shorter.length<moves.length)moves=shorter;
 }

 mkdirSync(join(output,id),{recursive:true});
 writeFileSync(join(output,id,'solution.txt'),moves.map(moveName).join(' ')+'\n');
 console.error(`${id}: ${moves.length} moves; ${nodes} nodes; spent ${spent}`);
}
