// Companion plates for the four outer rooms. Only the renderer owns them:
// no RNG, timers, probes or collision fields in the illustrated layers.
import { INK, TAU, wash, pool, path, box, oval, star } from "./book-ink.mjs";

const palettes = {
  kitchen:    ["#66e7ec", "#ffb14c", "#d1ede2", "#669bac"],
  study:      ["#7992ff", "#ff9333", "#ab6962", "#6c3854"],
  cat_palace: ["#dc90ff", "#ffb936", "#c2586e", "#692550"],
  rooftop:    ["#7cc7ff", "#58ffd5", "#518099", "#35376b"],
};
const gold = "#ffcf7a";
const cream = "#fff2cb";

function paw(g, x, y, color) {
  oval(g,x,y+3,12,8,color);
  for (const i of [-1,0,1]) oval(g,x+i*11,y+(i?-7:-13),4.2,5,color);
}

// World-space projections belong in the same bounded tiles as the floor,
// not in a screen-space tint. The ceiling light stays put as you drive.
export function drawNightLight(g, layout) {
  const {mapId, startPos} = layout;
  const [blue, amber] = palettes[mapId];
  g.save();
  g.fillStyle = "#1811393d";
  g.fillRect(0,0,layout.width,layout.height);
  for (const ob of layout.obstacles) {
    pool(g,ob.x+ob.w*.35,ob.y+ob.h,ob.w*.68+60,194,
      ob.kind==="tv" || ob.kind==="fridge" ? blue : amber,.36);
  }
  g.translate(startPos.x, startPos.y);
  pool(g,66,-65,420,506,blue,.43);
  pool(g,-161,105,292,212,amber,.34);
  if (mapId==="cat_palace") {
    // A scalloped brocade medallion in the velvet.
    for (let i=0;i<16;i++) {
      g.rotate(TAU/16);
      path(g,"M0 -121Q-33 -173 0 -208Q33 -173 0 -121Z","#ffb25615","#f1b47563",2);
      if (i%2) paw(g,0,-172,"#ffe09366");
      else star(g,0,-172,14,"#ffd37577");
    }
    oval(g,0,0,121,121,null,"#ffe09260",3);
    oval(g,0,0,112,112,null,"#ffe09260",1);
  } else if (mapId==="study") {
    // Brass zodiac inlay and ink stars.
    for (const r of [123,151,156]) oval(g,0,0,r,r,null,"#ffdb835a",2);
    g.save();
    for (let i=0;i<48;i++) {
      g.rotate(TAU/48);
      if (i%4) path(g,"M0 -129v-10",null,"#ffdf8861",2);
      else star(g,0,-137,10,"#fff2a18a");
    }
    g.restore();
    path(g,"M-110 -41L-65 -84L13 -73L72 -104L103 -29L33 40L-89 55",null,"#a9e5ff8a",1.4);
    for (const [x,y] of [[-110,-41],[-65,-84],[13,-73],[72,-104],[103,-29],[33,40],[-89,55]]) {
      star(g,x,y,8,"#fff6b2a8");
    }
  } else if (mapId==="rooftop") {
    // Wind-blown vine silhouettes and a diagonal string of porch lamps.
    path(g,"M-450 -220Q28 -6 462 -123",null,"#110b334d",4);
    for (let i=-6;i<=6;i++) {
      const x = i*66, y = -74+x*.1-x*x*.00038;
      pool(g,x,y,52,48,"#d6fbcb",.41);
      oval(g,x,y,5,10,"#b3ebd273");
      path(g,"M"+x+" "+(y+150)+"q25 2 38 -24q-29 -4 -38 24Z","#1c2b504e");
    }
  } else {
    // Long, soft checkerboard cast by a kitchen window.
    g.transform(1,.17,-.42,1,-123,-278);
    g.fillStyle = wash(g,0,0,0,510,"#a7f6fd7d","#91e8f843","#a7f6fd00");
    for (let i=0;i<3;i++) for (let j=0;j<4;j++) g.fillRect(i*110,j*130,98,118);
  }
  g.restore();
}

// A shared cookbook of little props, painted just once per plate.
function pie(g) {
  // Tart on a scalloped enamel dish; two lattice directions on the crust.
  oval(g,3,9,58,47,"#38153265");
  oval(g,0,2,58,46,"#7a9bb6",INK,3);
  oval(g,0,-3,58,46,cream,INK,2);
  oval(g,0,-4,52,40,null,"#398ca0",2);
  oval(g,0,-6,44,34,"#a33b42","#68323b",3);
  g.save(); g.clip();
  for (let i=-4;i<=4;i++) {
    path(g,"M"+(i*17-45)+" -49l90 89M"+(i*17+45)+" -49l-90 89",null,gold,5);
  }
  g.restore();
  oval(g,0,-6,43,33,null,"#efa24e",7);
  for(let i=0;i<20;i++) {
    const a=i*TAU/20;
    oval(g,43*Math.cos(a),-6+33*Math.sin(a),3,3,"#ffcf77");
  }
  path(g,"M-10 -8Q-28 -32 -1 -16L2 -8Q10 -28 22 -19Q15 -5 4 -4Z","#7cc56e",INK,2);
  oval(g,-2,-7,7,7,"#ff4e5e",INK,2);
  oval(g,-4,-10,2,2,cream);
}

function atlas(g) {
  g.rotate(-.16);
  box(g,-60,-43,128,100,8,"#2e103280");
  box(g,-62,-50,124,99,6,"#9e6048",INK,3);
  path(g,"M-58 -47Q-20 -57 0 -43Q26 -56 57 -46V41Q23 30 0 45Q-26 32 -58 40Z",cream,INK,2);
  path(g,"M0 -43V43M-5 -43V41",null,"#ae7650",2);
  oval(g,29,-9,23,23,"#3f4878","#cf8f57",2);
  path(g,"M14 -3L22 -20L35 -12L45 -19M12 2L26 6L37 -4",null,"#9bceda",1.2);
  for (const [x,y] of [[14,-3],[22,-20],[35,-12],[45,-19],[37,-4]]) star(g,x,y,3,cream);
  for (let k=0;k<6;k++) path(g,"M-51 "+(-33+k*10)+"q18 -4 36 1",null,"#af795b",1.8);
  path(g,"M22 21H36V59L29 51L22 59Z","#c64845",INK,1.6);
}

function kitten(g) {
  // Sleepy marmalade cat, dark ear tips and a curled, striped tail.
  oval(g,0,12,65,39,"#39133581");
  oval(g,8,2,54,40,"#e87f46",INK,3);
  path(g,"M10 -38l8 14l4 -12M31 -32l3 15l9 -10M49 -22l-5 16l13 -8","#a94735");
  path(g,"M43 -4Q79 37 12 39Q-4 37 -8 26Q-7 18 5 19Q47 26 43 -4Z","#ffac58",INK,3);
  path(g,"M12 21L19 34L24 20M37 14L43 28L45 10","#b35239");
  path(g,"M-59 2Q-66 -17 -60 -40L-40 -26Q-20 -31 -13 -24L7 -40Q11 -18 5 -5Q13 22 -24 25Q-53 30 -59 2Z","#ffb463",INK,3);
  path(g,"M-57 -17L-56 -31L-46 -21M-7 -19L3 -30L1 -16","#f0806f");
  path(g,"M-36 -25L-30 -14L-26 -25M-20 -26L-17 -14L-12 -23","#b75940");
  oval(g,-29,11,21,11,cream);
  path(g,"M-51 -2q5 9 13 0M-21 -2q6 9 13 0M-31 7h5l-2 3ZM-36 12q4 5 8 -1q4 6 8 0",null,INK,2.2);
  path(g,"M-48 7l-19 -4M-49 12l-17 5M-10 8l17 -4M-8 12l14 5",null,INK,1.4);
}

function telescope(g) {
  oval(g,4,23,55,14,"#18132766");
  path(g,"M-41 35L0 -6L39 37M0 -6V46",null,INK,9);
  path(g,"M-41 35L0 -6L39 37M0 -6V46",null,gold,4);
  g.rotate(-.49);
  box(g,-66,-16,110,19,6,"#29284d",INK,3);
  box(g,-37,-24,90,34,7,wash(g,0,-24,0,10,"#e8ebd6","#8cbec5","#406387"),INK,3);
  for(const x of [-37,-15,35]) box(g,x,-25,9,36,3,gold,INK,2);
  oval(g,54,-7,12,21,"#fdd284",INK,3);
  oval(g,55,-7,8,17,"#233261",INK,2);
  star(g,58,-14,6,"#bce9ff");
}

function lamp(g, tint) {
  pool(g,0,-6,66,73,tint,.87);
  oval(g,0,17,21,9,"#58303b",INK,2);
  oval(g,0,13,18,7,gold,INK,2);
  box(g,-4,-15,8,29,3,gold,INK,2);
  path(g,"M-14 -37Q0 -42 14 -37L26 -9Q2 2 -26 -9Z",wash(g,0,-38,0,-5,"#ff9164","#ffd675","#fffac2"),INK,2.2);
  path(g,"M-7 -37l-5 27M6 -37l6 27",null,"#fff6c6",2);
  star(g,-28,-8,7,cream);
}

const props = {kitchen:pie, study:atlas, cat_palace:kitten, rooftop:telescope};

function tabletop(g, map, kind) {
  const [, , light, dark] = palettes[map];
  const quilt = kind === "bed";
  box(g,3,12,294,147,19,wash(g,0,103,0,160,"#d48e55","#5f2f44","#392039"),INK,4);
  box(g,5,14,290,137,18,null,"#e39b64",2);
  const lid = box(g,0,0,300,139,20,wash(g,15,0,283,160,light,dark),INK,4);
  g.save(); g.clip(lid);
  if(map==="kitchen" || quilt) {
    if(quilt) { g.translate(153,0); g.rotate(.65); }
    for(let i=-6;i<14;i++) {
      path(g,"M"+i*24+" -220v550M-320 "+i*24+"h750",null,quilt?"#efb46f59":"#207c822f",quilt?2:10);
    }
  } else {
    for(let i=0;i<18;i++) {
      path(g,"M-6 "+i*8+"q30 5 72 0t102 0t130 -2",null,i%2?"#ffe6d32e":"#190c3044",1.7);
    }
  }
  g.restore();
  box(g,5,5,290,129,16,null,"#fff1b09c",2);
  if (map==="cat_palace" || map==="rooftop") {
    oval(g,111,71,86,57,map==="cat_palace"?"#722950":"#283460",gold,2);
    oval(g,111,71,80,52,null,"#ffe8a199",1);
    for (const x of [18,212,280]) star(g,x,21,6,gold);
  }
  g.save(); g.translate(110,72); props[map](g); g.restore();
  g.save(); g.translate(241,76); lamp(g,"#ffbc52"); g.restore();
  if(map==="cat_palace") paw(g,229,113,gold);
  if(map==="kitchen") {
    // The woven cloth has a row of little flour-white embroidered flowers.
    for (let i=0;i<8;i++) star(g,30+i*34,118,4+i%2,cream);
    for(const x of [192,203]) box(g,x,40,5,62,2,"#eaeedf",INK,1.5);
    oval(g,192,43,6,10,"#eaeedf",INK,1.5);
  }
}

function fridge(g) {
  const steel = wash(g,0,0,140,160,"#e0f0ca","#75cad4","#48769d");
  box(g,0,0,140,202,19,steel,INK,4);
  box(g,5,6,130,186,16,null,"#e3f4cb",1.8);
  path(g,"M1 88H139M4 92H136",null,INK,3);
  for(const y of [18,110]) box(g,12,y,11,55,5,cream,INK,2.5);
  g.save(); g.translate(77,45); g.rotate(.15);
  box(g,-23,-26,50,60,2,cream,INK,2); paw(g,1,7,"#c04652");
  oval(g,0,-21,7,7,"#d03e4f",INK,2); g.restore();
  for(let x=39;x<110;x+=8) path(g,"M"+x+" 169v12",null,"#295270",3);
  star(g,120,20,9,cream);
}

function shelves(g, map) {
  box(g,0,0,140,275,12,wash(g,0,0,80,280,"#bb7561","#66344c"),INK,4);
  const colors=["#df8b59","#4c8397","#904061","#8185ba","#65b6ac"];
  for (let k=0;k<4;k++) {
    g.save(); g.translate(10,11+k*66);
    box(g,0,0,120,55,5,"#27102e",INK,2);
    if(k===1 && map==="cat_palace") {
      g.translate(60,27); g.scale(.59,.54); kitten(g);
    } else {
      for(let i=0;i<7;i++) {
        const y=4+(i*9+k*7)%13;
        box(g,3+i*16,y,15,54-y,3,colors[(i+k)%5],INK,2);
        path(g,"M"+(6+i*16)+" "+(y+7)+"h9m-9 "+(33-y)+"h9",null,gold,2);
      }
    }
    g.restore();
    path(g,"M10 "+(69+k*66)+"h118",null,"#edab79",2);
  }
  star(g,124,11,8,cream);
}

export function drawNightSolid(g, ob, map) {
  const {x,y,w,h,kind} = ob;
  g.save();
  g.translate(x,y);
  g.lineJoin = g.lineCap = "round";
  pool(g,w/2,h+4,w/2+32,29,"#0e0822",.92);
  box(g,6,15,w+6,h+4,16,"#0c092979");
  box(g,1,5,w-1,h+6,16,"#211732",INK,4);
  if(kind==="fridge") { g.scale(w/140,h/202); fridge(g); }
  else if(kind==="bookshelf") { g.scale(w/140,h/275); shelves(g,map); }
  else {
    g.scale(w/300,h/160);
    tabletop(g,map,kind);
    for (const x of [53,148,243]) box(g,x-16,140,32,6,3,gold,INK,2);
  }
  g.restore();
}

// Same world-space edge allowance as the original coffee-table cover. Fade,
// search glints and red/gold risk markers remain live and never get baked.
export function nightCover(cache, hz, map) {
  let plate=cache.get(hz);
  if (!plate) {
    plate=document.createElement("canvas");
    plate.width=Math.ceil((hz.w+10)*1.5);
    plate.height=Math.ceil((hz.h+6)*1.5);
    const g=plate.getContext("2d");
    g.scale(plate.width/310,plate.height/186);
    g.translate(5,4);
    g.lineJoin=g.lineCap="round";
    tabletop(g,map,hz.kind);
    cache.set(hz,plate);
  }
  return plate;
}
