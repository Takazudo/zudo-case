"""ZUDO CASE acrylic through-slot study. Millimetres, right/back/up (+X/+Y/+Z).
Coordinates in each profile are XY (horizontal), XZ (ends) or YZ (sides).
The data here are independent of the viewer and fully define the sheet solids.
"""
from shapely.geometry import box, Polygon
from shapely.ops import unary_union
from itertools import product
import numpy as np

SIGNS=(-1,1)
def both(a):return (-a,a)
def rect(x,y,w,h):return box(x-w/2,y-h/2,x+w/2,y+h/2)
def profile(points,add=(),sub=()):
    raw=Polygon(points) if not isinstance(points,Polygon) else points
    outline=unary_union([raw,*add]).difference(unary_union(list(sub))).simplify(1e-8)
    assert outline.is_valid and outline.geom_type=='Polygon' and len(outline.interiors)==0
    return np.array(outline.exterior.coords[:-1]).round(6).tolist()

def layout(ten):
    X,Y,S,P=(168.7,150,80,90.131) if ten else (118.2,170.5,67.5,80)
    core=X-5.15 # 0.15 shoulder relief; tips finish 0.30 shy
    tip=X-.3
    tabX=(-96,0,96) if ten else both(59.5)
    W=64 if ten else 40
    tabY=(-95,-55,55,95) if ten else (-100,-60,60,100)
    wallB=(-114.40793,-35.94870,35.94870,114.40793) if ten else (-126.5,-25,25,126.5)
    railY=(-111.32828,-20.18774,20.18426,111.3248) if ten else (-134.53187,-67.26594,-.00001,67.26591,134.49654)
    railZ=66.82053 if ten else 56.68943
    ax=117.6863 if ten else 59.5
    ay=128.5 if ten else 85.25
    lipX=round(X*.395,6)
    cases=[]
    for d in (0,30,50):
        cap=d!=0
        R=P+d
        y=Y-(.6 if cap else 0)
        layer='lid'+str(d) if cap else 'body'
        zflat=lambda sign:R if cap else (36 if (ten and sign<0) else 0)
        def corner(sign):
            if cap:
                return [S+(R-S)/2] if d==30 else [S+16,R-16]
            return ([54] if sign<0 else [24,52]) if ten else [42.25]
        def add(key,title,axis,center,outline,holes,motion):
            cases.append(dict(id=layer+'-'+key,key=key,depth=d,title=title,axis=axis,center=center,outline=outline,
                              holes=holes,move=motion,tabs=[]))
            return cases[-1]
        def hole(u,v,w,h,kind='slot'):
            holes.append([kind,round(u,6),round(v,6),w,h])
        def tab(sheet,lo,hi,dst,kind):
            sheet['tabs'].append(dict(box=np.round([lo,hi],6).tolist(),to=layer+'-'+dst,kind=kind))
        def side(sign):return 'right' if sign==1 else 'left'
        def flat(sign):return 'roof' if cap else ('floor' if not ten else ('floor-back' if sign>0 else 'floor-front'))
        # End faces: tabs enter the flat plate. The two side panels capture their vertical edges.
        for s,name,msg in ((-1,'front','前板'),(1,'back','後板')):
            z=zflat(s);low,high=(S,R) if cap else (z+5,S)
            # Seat at z, or z+5, and recess the free tip by .3 mm.
            parts=[box(u-W/2,z-.1 if cap else z+.3,u+W/2,z+4.7 if cap else z+5.1) for u in tabX]
            parts += [rect(0,v,2*tip,12) for v in corner(s)]
            path=profile(box(-core,low,core,high),parts)
            holes=[]
            if cap:
                for u in both(ax):hole(u,R-(11 if ten else 10),5.5,10.5)
                for u in both(lipX):hole(u,S+16,5.5,5.5,'m5')
            elif ten and s>0:
                for i in range(-12,13):hole(i*11,46,3,32,'vent')
            elif not ten:
                for i in range(-8,8):hole(i*11+5.5,39.5,3,17,'vent')
            panel=add(name,('フタ' if cap else '本体')+'・'+msg,1,s*(y-2.5),path,holes,[0,s*54,0])
            yl,yh=sorted((s*y,s*(y-5)))
            for u in tabX:
                tab(panel,[u-W/2,yl,z if cap else z+.3],[u+W/2,yh,z+4.7 if cap else z+5],flat(s),'end')
            for j,v in product(SIGNS,corner(s)):
                x0,x1=sorted((j*core,j*tip))
                tab(panel,[x0,yl,v-6],[x1,yh,v+6],side(j),'corner')
            if cap:
                # Only the wide model needs a cut-out under the shallow-lid end brackets.
                clear=[rect(u,S+22,24,11.6) for u in both(ax)] if ten else []
                lip=profile(box(-X+5.6,S-5.5,X-5.6,S+22),sub=clear)
                holes=[]
                for u in both(lipX):hole(u,S+16,5.5,5.5,'m5')
                add('lip-'+name,'内ヘリ・'+msg[0],1,s*(y-7.5),lip,holes,[0,s*19,-12])
        # Full-width floors and one-piece roof. A straight boundary is kept all along the step.
        for f in (SIGNS if ten and not cap else (0,)):
            q=[f] if f else SIGNS
            z=zflat(f)
            ya,yb=(-y,0) if f<0 else ((0,y) if f>0 else (-y,y))
            holes=[]
            if ten: base=box(-core,ya-(4 if ya else 0),core,yb+(4 if yb else 0)); ears=[]
            else:
                base=box(-core,ya,core,yb)
                ears=[Polygon([(u-28,s*(y-.1)),(u-28,s*y),(u-24,s*(y+4)),(u+24,s*(y+4)),(u+28,s*y),(u+28,s*(y-.1))]) for s,u in product(q,tabX)]
            for s,u in product(q,tabX): hole(u,s*(y-2.5),W+.4,5.4,'socket')
            ys=[v for v in tabY if ya<v<yb]
            path=profile(base,ears+[rect(0,v,2*tip,20) for v in ys])
            if cap:
                for s in SIGNS:
                    for u in both(ax): hole(u,s*(y-16),5.5,10.5)
                    for v in both(ay): hole(s*(X-16),v,10.5,5.5)
            else:
                for s,v in product(SIGNS,wallB):
                    if ya<v<yb:hole(s*(152.7 if ten else 100),v,10.5,5.5)
            title='フタ・天板' if cap else ('本体・'+({0:'底板',1:'後底板',-1:'前底板'}[f]))
            panel=add(flat(f),title,2,z+2.5,path,holes,[0,f*8,49 if cap else -42])
            for j,v in product(SIGNS,ys):
                x0,x1=sorted((j*core,j*tip))
                tab(panel,[x0,v-10,z],[x1,v+10,z+5],side(j),'flat')
        for j in SIGNS:
            holes=[]
            if cap:
                low=S; high=R+8.5
                base=box(-y,low,y,high)
                ext=[(s,corner(s)[0]-10,corner(s)[-1]+10) for s in SIGNS]
                for u in both(ay):hole(u,R-(11 if ten else 10),5.5,10.5)
            else:
                if ten:
                    base=Polygon([(-y,32.5),(0,32.5),(0,-3.5),(y,-3.5),(y,S),(-y,S)])
                    ext=[(-1,44,64),(1,14,62)]
                    for i in (1,4,5,6,7,8,9,12):
                        hole(-i*11,56,3,18,'vent')
                        hole(i*11,46,3,32,'vent')
                else:
                    base=box(-y,-3.5,y,S)
                    ext=[(s,14,51.5) for s in SIGNS]
                    for i in range(-13,14):hole(i*11,39.5,3,17,'vent')
                for u in wallB:hole(u,zflat(u)+(15.5 if ten else 18.2),5.5,10.5)
                for u in railY:hole(u,railZ,5.5,5.5,'m5')
            for v in tabY:hole(v,zflat(v)+2.5,20.4,5.4,'socket')
            for s in SIGNS:
                for v in corner(s):hole(s*(y-2.5),v,5.4,12.4,'socket')
            extensions=[Polygon([(s*(y-.1),a-4),(s*y,a-4),(s*(y+4),a),(s*(y+4),b),(s*y,b+4),(s*(y-.1),b+4)]) for s,a,b in ext]
            path=profile(base,extensions)
            add(side(j),('フタ' if cap else '本体')+'・'+('左側板' if j<0 else '右側板'),0,j*(X-2.5),path,holes,[j*64,0,0])
    return cases
