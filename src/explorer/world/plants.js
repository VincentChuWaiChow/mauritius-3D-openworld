/** Every plant's geometry. Each draws triangles through emit(color,a,b,c), counter-clockwise
 * seen from outside, standing on ground height y. A seed fixes shape, lean and tone.
 * Units are 10 m; trees are drawn oversized so they read at street view.
 */
// Dark to light: a tree takes three neighbouring tones for underside, side and top.
export const LEAVES=['#2c5135','#35603c','#437344','#54864a','#699a50'];
export const PALM=['#3d7040','#55893f','#76a344'];
export const FILAO=['#60776a','#71887a','#879b88'];
export const CANE=['#6f9440','#93b352'];
export const BARK=['#6f5a43','#927b5c'];
const TAU=Math.PI*2;
const random=(seed,n)=>{const x=Math.sin(seed*127.1+n*311.7)*43758.5453;return x-Math.floor(x);};
// Three-sided stem from a to b; rb=0 makes a spike.
function trunk(emit,color,a,b,ra,rb){
 const at=(p,r,i)=>[p[0]+Math.cos(i*TAU/3)*r,p[1],p[2]+Math.sin(i*TAU/3)*r];
 for(let i=0;i<3;i++){
  emit(color,at(a,ra,i),at(b,rb,i),at(a,ra,i+1));
  if(rb)emit(color,at(b,rb,i),at(b,rb,i+1),at(a,ra,i+1));
 }
}
// Rounded, open-bottomed lump of foliage in 3*n triangles: cap, sides and shaded underside.
function lobe(emit,[under,side,top],[x,y,z],r,h,n,seed){
 const ring=(radius,dy,turn,k)=>Array.from({length:n},(_,i)=>{
  const a=(i+turn+random(seed,k)*n)*TAU/n,w=radius*(.82+random(seed,k+i+1)*.34);
  return [x+Math.cos(a)*w,y+dy+(random(seed,k+i+9)-.5)*h*.25,z+Math.sin(a)*w];
 });
 const low=ring(r*.68,-h*.45,0,0),high=ring(r,h*.05,.5,0),apex=[x,y+h*.6,z];
 for(let i=0;i<n;i++){
  const j=(i+1)%n;
  emit(under,low[i],high[i],low[j]);
  emit(side,high[i],high[j],low[j]);
  emit(top,apex,high[j],high[i]);
 }
}
export function broadleaf(emit,x,y,z,size=1,seed=0,leaves=LEAVES){
 const s=size*(.88+random(seed,1)*.24),turn=random(seed,2)*TAU,k=Math.floor(random(seed,3)*(leaves.length-2));
 const tones=leaves.slice(k,k+3),tall=.85+random(seed,4)*.3;
 const at=(out,up,a)=>[x+Math.cos(turn+a)*out*s,y+up*s*tall,z+Math.sin(turn+a)*out*s];
 trunk(emit,BARK[0],[x,y,z],at(0,.55,0),.07*s,0);
 lobe(emit,tones,at(.07,.55,0),.36*s,.6*s*tall,7,seed+1);
 lobe(emit,tones,at(.19,.47,2.6),.27*s,.46*s*tall,5,seed+2);
}
export function palm(emit,x,y,z,size=1,seed=0){
 const s=size*(.85+random(seed,1)*.3),turn=random(seed,2)*TAU,lean=(.12+random(seed,3)*.2)*s;
 const at=(out,up)=>[x+Math.cos(turn)*out,y+up*s,z+Math.sin(turn)*out];
 const knee=at(lean*.3,.55),head=at(lean,1.04);
 trunk(emit,BARK[1],[x,y,z],knee,.055*s,.04*s);
 trunk(emit,BARK[1],knee,head,.04*s,.028*s);
 for(let i=0;i<7;i++){
  const a=turn+(i+random(seed,i+10)*.5)*TAU/7,r=(.34+random(seed,i+20)*.12)*s,c=Math.cos(a),d=Math.sin(a);
  const rise=(i%2?.17:.07)*s,width=.09*s,color=PALM[(i+seed)%2+(i%2)];
  const point=(out,side,up)=>[head[0]+c*out-d*side,head[1]+up,head[2]+d*out+c*side];
  const mid=point(r*.6,0,rise),left=point(r*.52,width,rise-.07*s),right=point(r*.52,-width,rise-.07*s);
  const tip=point(r,0,rise-(.2+random(seed,i+30)*.14)*s);
  emit(color,head,left,mid);emit(color,head,mid,right);
  emit(color,mid,left,tip);emit(color,mid,tip,right);
 }
}
// Six-faced spindle from bottom to tip around a ragged waist.
function wisp(emit,color,low,waist,tip,r,seed){
 const ring=[0,1,2].map(i=>{
  const a=(i+random(seed,9))*TAU/3,w=r*(.65+random(seed,i)*.7);
  return [waist[0]+Math.cos(a)*w,waist[1]+(random(seed,i+3)-.5)*r,waist[2]+Math.sin(a)*w];
 });
 ring.forEach((p,i)=>{const q=ring[(i+1)%3];emit(color,tip,q,p);emit(color,low,p,q);});
}
export function filao(emit,x,y,z,size=1,seed=0){
 const s=size*(.82+random(seed,1)*.3),turn=random(seed,2)*TAU,lean=(.1+random(seed,3)*.2)*s;
 const at=(up,out=0,a=0)=>[x+Math.cos(turn)*lean*up*up+Math.cos(a)*out*s,y+up*1.8*s,z+Math.sin(turn)*lean*up*up+Math.sin(a)*out*s];
 trunk(emit,BARK[0],[x,y,z],at(.75),.05*s,0);
 // Loose upswept tufts at uneven heights and reaches, leaving a ragged outline.
 for(let i=0;i<6;i++){
  const up=.34+i*.11+random(seed,i+10)*.06,a=i*2.4+random(seed,i+20),out=i<5?.05+random(seed,i+30)*.09:0;
  wisp(emit,FILAO[(i+seed)%3],at(up-.15,out*.2,a),at(up,out,a),at(Math.min(1,up+.16+random(seed,i+40)*.12),out*1.7,a),(.2-i*.017)*s,seed*7+i);
 }
}
// The flame tree of Mauritian towns, in flower from November to January.
export const FLAMBOYANT=['#7d3a26','#b8432b','#d9562f'];
export const flamboyant=(emit,x,y,z,size,seed)=>broadleaf(emit,x,y,z,size,seed,FLAMBOYANT);
// Two rows of standing cane, 13 m square, leaves touching. Every piece begins and ends alike,
// so whichever piece comes next, the rows run on; between its ends the crest rises, dips and leans.
export function cane(emit,x,y,z,size=1,seed=0){
 const at=(i,up,across)=>[x+(i*1.3/3-.65)*size,y+up*size,z+across*size],[shade,sun]=CANE;
 for(const row of [-.325,.325])for(let i=0;i<3;i++){
  const crest=i=>{const n=i%3?seed*9+i:0;return at(i,.22+random(n,1)*.1,row+(random(n,2)-.5)*.16);};
  const p=crest(i),q=crest(i+1),low=(i,side)=>at(i,.06,row+side*.325);
  emit(sun,low(i,1),low(i+1,1),q);emit(sun,low(i,1),q,p);
  emit(shade,low(i+1,-1),low(i,-1),p);emit(shade,low(i+1,-1),p,q);
 }
}
// Black basalt cleared from the fields and piled along their edges.
export const BASALT=['#4a4743','#5d5953'];
export function boulders(emit,x,y,z,size=1,seed=0){
 for(let i=0;i<4;i++){
  const a=i*1.7+random(seed,i)*1.2,out=i?.3:0,r=(.34-i*.04)*size,cx=x+Math.cos(a)*out*size,cz=z+Math.sin(a)*out*size,h=(i?.24:.46)*size;
  const ring=[0,1,2,3].map(n=>{const t=a+n*TAU/4,w=r*(.75+random(seed,i*4+n+9)*.5);return [cx+Math.cos(t)*w,y,cz+Math.sin(t)*w];});
  ring.forEach((p,n)=>emit(BASALT[(n+i)%2],p,[cx,y+h,cz],ring[(n+1)%4]));
 }
}
