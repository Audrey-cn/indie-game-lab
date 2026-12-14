import { wash, path, box, oval, star } from "./book-ink.mjs";

const ink = "#412e42", red = "#b34c40", walnut = "#85543f";
const brush = 'Kaiti SC, STKaiti, KaiTi, "Noto Serif CJK SC", Georgia, serif';
const mono = 'ui-monospace, Menlo, Consolas, monospace';

function pawStamp(g, x, y, label, color) {
  g.save();
  g.translate(x, y);
  g.rotate(-.21);
  oval(g, 0, 0, 48, 48, null, color, 3);
  oval(g, 0, 0, 43, 43, null, color, 1);
  for (let i=0; i<4; ++i) oval(g, (i-1.5)*12, i===0 || i===3 ? -19 : -27, 5, 6, color);
  path(g, "M-16 -7C-9 -23 6 -23 17 -6Q21 6 0 1Q-21 6 -16 -7Z", color);
  g.font = "bold 19px " + brush;
  g.fillStyle = color;
  g.textAlign = "center";
  g.fillText(label, 0, 25);
  g.restore();
}

export function renderReceiptPoster({extracted,value,cleanPct,stars,wave,kills,lootNames,modeLabel,streak,rescuedGhost}) {
  const c = document.createElement("canvas");
  c.width = 1080; c.height = 1440;
  const g = c.getContext("2d");
  g.scale(2,2);
  g.lineJoin = g.lineCap = "round";
  const color = extracted ? "#27716b" : red;
  const line = (text,x,y,size,font=brush,fill=ink,width=410) => {
    g.fillStyle=fill;
    g.font="bold "+size+"px "+font;
    g.fillText(text,x,y,width);
  };
  g.fillStyle = "#1d192b";
  g.fillRect(0,0,540,720);
  let ticket="M24 25";
  for (let i=0; i<41; i++) ticket+="l6 -6l6 6";
  ticket+="V690";
  for (let i=0; i<41; i++) ticket+="l-6 6l-6 -6";
  path(g,ticket+"Z",wash(g,20,20,440,710,"#ffedc8","#fff5df","#f5deb4"));
  for (let y=45; y<676; y+=13) path(g,"M32 "+y+"h476",null,"#7b3e3210",.8);
  // Crescent, moonlit stripe and a small hand-numbered stub.
  path(g,"M81 53A28 28 0 1 0 105 93A26 26 0 0 1 81 53Z",ink);
  star(g,100,63,10,red);
  line("夜巡收据",123,93,43);
  line("半夜扫地机   /   ROOMBA RAID",57,133,19,mono,walnut,340);
  pawStamp(g,429,98,extracted?"归桩":"回收",color);
  line(modeLabel,57,174,18,mono,ink,426);
  g.setLineDash([6,6]);
  path(g,"M34 193h472M34 431h472M34 602h472",null,"#aa7359",1.8);
  g.setLineDash([]);
  for (const y of [193,431,602]) for(const x of [24,516]) oval(g,x,y,8,8,"#1d192b");
  line(extracted?"今晚实拿":"本局损失 · 已扣除保底",57,229,21);
  g.textAlign="right";
  line("★".repeat(stars)+"☆".repeat(3-stars),480,229,28,brush,color);
  g.textAlign="left";
  line("¥"+value.toLocaleString(),52,294,60,mono,color,424);
  const table = [["清扫进度",cleanPct+"%"],["撑过的波次 / 清怪","第 "+wave+" 波 · "+kills+" 只"],["连续撤离",streak+" 晚"]];
  for(const [i,[k,v]] of table.entries()) {
    const y=338+i*34;
    line(k,57,y,21,brush,walnut);
    g.textAlign="right"; line(v,480,y,20,mono,ink,230); g.textAlign="left";
  }
  line("今夜遇见",57,467,22);
  if(lootNames.length>4) line("等 "+lootNames.length+" 件",173,466,17,brush,walnut);
  const list=lootNames.length ? lootNames.slice(0,4) : ["今晚没找到失物，但地板亮了一点。"];
  list.forEach((name,i)=>line("· "+name,58,497+i*27,19,brush,ink,420));
  if(rescuedGhost) line("也替 @"+rescuedGhost+" 收好了一份。",54,631,17,brush,walnut,298);
  g.save(); g.translate(54,663); g.rotate(-.035);
  line(extracted?"明早，在玄关等你。":"晚安。留盏灯给你。",0,0,25,brush,walnut,293);
  g.restore();
  // Drowsy robot doodle. No code on the paper; sharing lives outside it.
  g.save(); g.translate(428,646); g.rotate(.05);
  path(g,"M-43 7l-18 1m22 4-19 10m97-13 17 9m-18-14 20 2",null,ink,3);
  box(g,-44,-7,88,30,15,"#b9794a",ink,3);
  oval(g,0,-4,44,21,"#f5ce85",ink,3);
  oval(g,0,-6,32,13,ink);
  path(g,"M-21 -6q6 7 13 0m14 0q6 7 14 0M-1 -20q-6-18 4-16t3 9",null,"#f7dfbd",3);
  path(g,"M-1 -20q-6-18 4-16t3 9",null,ink,2.5);
  star(g,-53,-14,8,color); star(g,43,-25,6,color);
  g.restore();
  return c.toDataURL("image/png");
}
