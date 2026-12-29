import {fromPoints,local,round,C,assembly,skinMm} from './geometry.mjs';
const svg=(title,w,h,body)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img"><title>${title}</title>
<rect width="100%" height="100%" fill="#f5f9fa"/><g font-family="sans-serif" font-size="16" fill="#162c37">
<text x="20" y="26" font-weight="bold">${title}</text>${body}</g></svg>\n`;
const path=loops=>loops.map(l=>'M'+l.map(p=>p.map(round).join(',')).join('L')+'Z').join('');
export function section(key,k,parts,top){
  const x=round(k.c.x*(k.c.frame?.52:.395)),y=k.c.y;
  const shapes=[];
  for(const p of parts){
    if(!['sheet','guard'].includes(p.role)||p.bounds[0][0]>=x||p.bounds[1][0]<=x)continue;
    // Perforated display walls contain triangulation seams. Cut the canonical 5 mm profile.
    let solid=p.m;
    if(p.profile){
      const {outer,holes,t,axis,mid}=p.profile;
      const plate=C.evenOdd([outer,...holes]).extrude(t);
      solid=axis===2?plate.translate(0,0,mid-t/2):assembly(plate,{axis,s:1,r:mid+t/2-skinMm});
    }else if(!solid)solid=fromPoints(p.points);
    const loops=local(solid,{axis:0,s:-1,r:-skinMm}).slice(x).toPolygons();
    shapes.push(`<path d="${path(loops)}" fill="${p.role==='guard'?'#2e3941':'#a2e5df'}" fill-rule="evenodd" stroke="#18434c" stroke-width=".1"/>`);
  }
  const cols=[-1,1].map((dir,i)=>{
    const z=top?k.c.z:dir===-1&&k.c.ten?36:0;
    const x0=20+i*370;
    return `<text x="${x0}" y="58">${i?'後':'前'}　Y = ${dir*y}　Z = ${z} mm</text>
      <svg x="${x0}" y="72" width="350" height="370" viewBox="-23 -18 46 48">
      <g transform="scale(${-dir} -1) translate(${-dir*y} ${-z})">${shapes.join('')}</g>
      <path d="M-23 0H23 M0 -18V30" stroke="#d65436" stroke-dasharray=".75 .5" stroke-width=".12"/>
      <path d="M10 24h5" stroke="#18434c" stroke-width=".4"/><text x="10" y="27" font-size="2">5 mm</text></svg>`;
  });
  return svg(key+' · '+(top?'上部・着座':'下部・底板')+'　X = '+x+' mm',760,485,cols.join('')+
    '<text x="20" y="468">左が外側　右が内側　板（青緑）・枠（黒）　破線は各図の基準位置</text>');
}
export function overlay(key,frames){
  const rows=frames.flatMap(f=>f.tabs.map(t=>({f,t})));
  return svg(key+' · ねじ受け　現行（赤）と細枠（青破線）',960,56+Math.ceil(rows.length/4)*182,rows.map(({f,t},i)=>{
    const [u,v]=t.center;
    const original=C.evenOdd([t.outer,t.hole]),actual=f.unit.slice(.72).intersect(C.nonZero([t.outer]));
    return `<g transform="translate(${i%4*240+120} ${Math.floor(i/4)*182+48})" text-anchor="middle">
    <text y="6" font-size="13">${f.id} · #${t.index}</text><text y="23" font-size="12">u ${round(u)}　Z ${round(v)} mm</text>
    <g transform="translate(0 94) scale(4 -4) translate(${-u} ${-v})" fill="none">
    <path d="${path(original.toPolygons())}" stroke="#bd4133" stroke-width=".45"/>
    <path d="${path(actual.toPolygons())}" stroke="#036988" stroke-width=".35" stroke-dasharray="1 .7"/></g></g>`;
  }).join(''));
}
