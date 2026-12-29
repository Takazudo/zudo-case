// Cut the front of the enclosure through the guide or its fixture. +u faces inwards.
export function section(c,open){
 const pa=c.frame;
 const dims=pa?{lip:3.2,gap:.65}:{lip:5,gap:.6};
 const s=7.3,origin=218,base=346, X=u=>origin+s*u,Y=z=>base-s*z;
 const plate=['#cef0eb','#488a84'],guide=['#7acbc1','#0a655e'],guard=['#344445','#152729'],steel=['#c1cacf','#4d6267'],muted='#465d61',a='#006b64';
 const label=(x,y,str,align='start',color=muted,b=550,size=18)=>'<text x="'+x+'" y="'+y+'" text-anchor="'+align+'" font-size="'+size+'" fill="'+color+'" font-weight="'+b+'">'+str+'</text>';
 const block=(x1,x2,z1,z2,col,extra='')=>'<rect x="'+X(x1)+'" y="'+Y(z2)+'" width="'+(x2-x1)*s+'" height="'+(z2-z1)*s+'" fill="'+col[0]+'" stroke="'+col[1]+'" stroke-width="1.4" '+extra+'/>';
 const path=(line,col=muted,dash='')=>'<path d="'+line+'" fill="none" stroke="'+col+'" stroke-width="1.35" stroke-dasharray="'+dash+'"/>';
 const point=(x,y,c=muted)=>'<circle cx="'+x+'" cy="'+y+'" r="3.1" fill="'+c+'"/>';
 const lead=(x,z,x1,y1,str,c=muted)=>{
   const xx=X(x),yy=Y(z),go=x1>xx?1:-1;
   return path('M'+xx+' '+yy+' H'+(xx+go*28)+' L'+(x1-go*14)+' '+y1+' H'+x1,c)+point(xx,yy,c)+label(x1+go*8,y1+6,str,go>0?'start':'end',c);
 };
 let p=label(12,24,'外側','start',muted,500,16)+label(568,24,'内側   /   mm','end',muted,500,16);
 let dz=+open,u=5+dims.gap,down=dz-5.5;
 p+=path('M15 '+Y(0)+' H558','#95b3b3','6 5');
 p+=block(0,5,-12,pa?-1:0,plate);
 p+=block(pa?0:.6,pa?5:5.6,dz+(pa?1:0),dz+24,plate);
 p+=block(u,u+dims.lip,down,dz+(pa?3:22),pa?guard:guide);
 if(pa){
   p+=block(-3,0,-6,0,guard)+block(0,5,-1,0,guard);
   p+=block(-3,0,dz,dz+6,guard)+block(0,5.65,dz,dz+1,guard);
   p+=lead(-1.5,dz+3,145,Y(dz+3)-20,'蓋の下縁');
   p+=lead(2,dz+13,143,Y(dz+13)-12,'蓋の前板');
   p+=lead(7.25,dz-2,375,Y(dz)-30,'PA12 位置決め片',a);
   p+=lead(-1.5,-2.5,140,Y(-1)+11,'本体の上縁');
   p+=lead(2.5,-8.8,145,Y(-9)+8,'本体の前板');
   p+=path('M'+X(3.5)+' '+Y(-12)+' V'+Y(-1),'#c17b34','5 3')+lead(3.5,-10.2,362,428,'元の板の外面','#965516');
 }else{
   const axis=dz+16;
   // M5 through two 5 mm plates. Dimensions match fixing() in solids.js.
   p+=block(.6,10.6,axis-2.75,axis+2.75,['white',muted]);
   p+=block(-.4,.6,axis-6,axis+6,guard)+block(-2.85,-.4,axis-4.65,axis+4.65,steel,'rx="3"');
   p+=block(-3.09,-2.85,axis-3.98,axis+3.98,steel);
   p+=block(10.6,15.2,axis-4.62,axis+4.62,steel,'rx="2"')+block(-.4,16.06,axis-2.5,axis+2.5,steel);
   p+=path('M'+X(-4)+' '+Y(axis)+' H'+X(17),'#78878b','8 3 1 3');
   p+=lead(-1,axis,143,Y(axis)-17,'M5 ねじ');
   p+=lead(12.9,axis+3,378,Y(axis+3)-10,'M5 六角ナット');
   p+=lead(.1,axis-5,143,Y(axis-5),'外座金');
   p+=lead(3,dz+5,146,Y(dz+5),'蓋の前板');
   p+=lead(8.1,dz+8.8,378,Y(dz+8.8),'別板のヘリ  5 mm',a);
   p+=lead(2.5,-5,145,Y(-5)+6,'本体の前板');
 }
 const rem=Math.max(0,5.5-dz);
 if(rem>0){
   p+=path('M'+X(u+dims.lip)+' '+Y(down)+' H350 M340 '+Y(0)+' v'+(s*rem)+' M334 '+Y(0)+' h12 M334 '+Y(down)+' h12',a);
   p+=label(365,Y(-rem*.5)+7,'差し込み '+rem.toFixed(1),'start',a,650);
 }else p+=label(365,Y(0)+18,'ヘリが外れた状態','start',a,650);
 if(!pa)p+=path('M'+X(5)+' '+Y(-2.8)+' L346 420 H370',a)+point(X(5.3),Y(-2.8),a)+label(380,426,'片側の隙間 0.6','start',a);
 p+=path('M'+X(pa?0:.6)+' '+Y(dz+24)+' h'+s*5,'#f3f7f7');
 p+=path('M'+X(0)+' '+Y(-12)+' h'+s*5,'#f3f7f7');
 return '<svg role="img" aria-label="前側接合部の断面。右が内側" viewBox="0 0 580 450" xmlns="http://www.w3.org/2000/svg">'+p+'</svg>';
}
