"""7U40 R12 body: thick outside shells with panel grooves, half-lap station joints, loose liners.

Geometry in assembly coordinates, millimetres. Original R10 inputs are read-only.
"""
import math
from collections import defaultdict
import cadquery as cq
from .core import *

JX=P['joint_stations']['front_back_x'][1]
JY=P['joint_stations']['side_y'][1]
ZS=[36.5,P['hardware']['upper_corner_axis_z']]
UPPER_Z=P['joint_stations']['upper_axis_z']
MOUNT_Z=68.1894265
MOUNT_Y=[u-157.377228 for u in [22.8453565,90.111288,157.37722,224.6431425,291.873764]]
LENGTH=P['slots']['new_length']; SW=P['slots']['width']
EDGE_GAP=P['locators']['panel_edge_gap']

def stations(f):
    if f in ('front','back'):return [-JX,JX]
    return [-JY,0.,JY] if P['joint_stations']['side_existing_center_retained'] else [-JY,JY]
def jstation(f):return JX if f in ('front','back') else JY
def width(f):return W if f in ('front','back') else D

def corner_key(f,sign):
    return {'front':(sign,-1),'back':(-sign,1),'right':(1,sign),'left':(-1,-sign)}[f]

def hole(f,u,v,ang,kind,status='retained',inward=None):
    if ang is None:du=dv=0
    elif inward is not None:du,dv=inward
    elif kind=='corner':du,dv=-math.copysign(1,u),0
    elif kind=='upper':du,dv=0,-1
    elif f=='floor':
        du,dv=(-math.copysign(1,u),0) if ang==0 else (0,-math.copysign(1,v))
    else:du,dv=0,1
    uc,vc=u+2.5*du,v+2.5*dv
    return dict(face=f,u=u,v=v,uc=uc,vc=vc,angle=ang,kind=kind,status=status,
                length=None if ang is None else LENGTH,width=SW,
                inward=[du,dv],old_length=None if ang is None else 10.5,
                near_end_preserved=ang is not None)

def panel_rows(f):
    if f=='floor':
        rows=[hole(f,x,sy*(YM-10),90,'floor-front') for sy in (-1,1) for x in (-JX,JX)]
        rows += [hole(f,sx*(XM-10),y,0,'floor-side','relocated' if y else 'retained') for sx in (-1,1) for y in stations('right')]
    else:
        short=f in ('front','back')
        rows=[hole(f,u,11.5,90,'lower','relocated' if not short and u else 'retained') for u in stations(f)]
        # Upper stations have no L bracket to chase (user decision 2026-12-06): round hole on the screw axis.
        rows += [hole(f,u,UPPER_Z,None,'upper','round') for u in (-jstation(f),jstation(f))]
        edge=XM-10 if short else YM-10
        rows += [hole(f,s*edge,z,0,'corner','relocated' if z>60 else 'retained') for z in ZS for s in (-1,1)]
        if not short:rows += [hole(f,a if f=='right' else -a,MOUNT_Z,None,'rail') for a in MOUNT_Y]
    # No dedicated hanging holes; anodizing fixtures for the sheets are unconfirmed.
    for k,r in enumerate(rows):r['id']=f'{f}-{k}'
    return rows

def panel_blank(f,clearance=False):
    c=.1 if clearance else 0
    if f=='floor':return box(-W/2-c,W/2+c,-D/2-c,D/2+c,-T,0)
    a=(XM-EDGE_GAP) if f in ('front','back') else D/2
    return box(-a-c,a+c,T+EDGE_GAP-c,H,-T-c,c)

def panel_shape(f):
    s=panel_blank(f)
    for r in panel_rows(f):
        cut=disk(r['uc'],r['vc'],-T-1,1,r['width']/2) if r['angle'] is None else slot(r['uc'],r['vc'],LENGTH,SW,-T-1,1,r['angle'])
        s=s.cut(cut)
    return s.clean()

# ---------------------------------------------------------------------------
# R12 printed guards.  Every piece goes on with one straight push and the
# screws do the holding.  Station joints are flush half-laps (two equal leaves
# inside the skin); the corner leaf lies under the span leaf, so the build
# order is "four corners first, eight spans afterwards".
#
# Grooves (user decision 2026-12-06: the R11-04 panel grooves were convenient
# in the real build): the guards, not the liners, set the sheet spacing.  A
# 0.8 mm rib fills the floor-to-wall gap under every bottom guard, and each
# corner guard grips its side-sheet end with a 0.8 mm inner wall.  That wall
# is thin enough to pass the 1 mm gap at the front/back sheet end, so a
# corner guard slides on along the side sheet (Y) and nothing is trapped.
# ---------------------------------------------------------------------------
N0,N1=GAP,GAP+SKIN            # outer skin, face-normal range
LEAF=SKIN/2                   # half-lap leaf
LIP=SKIN                      # under-floor lip thickness
COVER=P['guard']['cover']
SHOULDER=P['guard']['station_shoulder']
EAR_LOW=64.0                  # lower end of the upper station plaque
PAD_TOP=28.0                  # upper end of the lower station plaque
TOP_HOLE_V=UPPER_Z             # upper screw axis, unchanged from R11-04
FENCE=(-GAP-T-WALL,-GAP-T)    # inside top fence, lid datum (-2.6 .. -1.6)
_C=(EDGE_GAP-P['guard']['gap_rib'])/2
RIB_V=(T+_C,T+EDGE_GAP-_C)    # rib in the floor-to-wall gap (Z 1.6 .. 2.4)
_C=(EDGE_GAP-P['guard']['groove_wall'])/2
FIN_N=(-T-EDGE_GAP+_C,-T-_C)  # groove wall inside a side sheet; also clears the gap at a front/back sheet end
GROOVE_FROM=10.5              # groove walls start this far outside a station centre, clear of liner and ear

def gap_rib(u0,u1):
    """Rib under a wall sheet: the floor edge sits below it, the wall stands on it."""
    return box(u0,u1,*RIB_V,-T,N0+.5)

def side_groove(j,kind):
    """Inner walls of a corner guard's side-sheet groove, +u end, side faces only."""
    end=D/2+N0+.5
    if kind=='top':return [box(j+GROOVE_FROM,end,H-COVER,H,*FIN_N)]
    return [box(j+GROOVE_FROM,end,RIB_V[0],T+EDGE_GAP+COVER,*FIN_N),      # low wall inside the sheet
            box(j+GROOVE_FROM,D/2,*RIB_V,FIN_N[0],-T),                   # joins it to the rib under the sheet
            box(YM+GAP,end,RIB_V[0],H,*FIN_N)]                           # ridge in the gap at the front/back sheet end

def top_profile(u0,u1,fence):
    ss=[box(u0,u1,H-COVER,H+1,N0,N1),box(u0,u1,H,H+1,FENCE[0],N1)]
    if fence:ss.append(box(u0,u1,H-COVER,H,*FENCE))
    return fuse(ss)

def bottom_profile(u0,u1):
    return fuse([box(u0,u1,-LIP,COVER,N0,N1),box(u0,u1,-LIP,0,-7.5,N1)])

def floor_slot(u,v0,v1,center_n=-14):
    return slot(u,center_n,LENGTH,SW,-v1-1,-v0+1,90).rotate((0,0,0),(1,0,0),90)

def floor_block(u0,u1,v0,v1,n0,n1):
    return cq.Workplane('XY').newObject([box(u0,u1,v0,v1,n0,n1)]).edges('|Y').fillet(1.5).val()

def mirror_u(s):return s.mirror('YZ')

def span_top_end(j):
    """+u end of a top span: outer leaf, cap over the lap and the inside ear."""
    plaque=rr(j-10-SHOULDER,j+10-SEAM,EAR_LOW,H+5,0,SKIN,1.5).intersect(box(j-20,j+20,EAR_LOW-1,H+1,-1,SKIN+1))
    plaque=plaque.cut(box(j-10,j+11,EAR_LOW-1,H,-1,LEAF))
    cap=box(j-10,j+10-SEAM,H,H+1,FENCE[0],SKIN)
    inner=rr(j-10,j+10-SEAM,EAR_LOW,H,-T-1,-T,1.5)
    s=fuse([plaque,cap,inner,box(j-10,j+10-SEAM,H-COVER,H,-T-1,-T)])
    # Upper stations have no L bracket to chase: a plain M5 clearance hole.
    return s.cut(disk(j,TOP_HOLE_V,-T-2,SKIN+1,SW/2)).clean()

def corner_top_end(j):
    """Station end of a corner's upper arm: the under leaf of the half-lap."""
    plaque=rr(j-10+SEAM,j+10+SHOULDER,EAR_LOW,H+5,0,SKIN,1.5).intersect(box(j-20,j+20,EAR_LOW-1,H+1,-1,SKIN+1))
    plaque=plaque.cut(box(j-11,j+10,EAR_LOW-1,H+2,LEAF,SKIN+1)).cut(box(j-11,j+10,H,H+2,-1,SKIN+1))
    return plaque.cut(disk(j,TOP_HOLE_V,-1,SKIN+1,SW/2)).clean()

def _bottom_l(u0,u1):
    wall=rr(u0,u1,-LIP-4,PAD_TOP,0,SKIN,1.5).intersect(box(u0-1,u1+1,-LIP,PAD_TOP+1,-1,SKIN+1))
    floor=floor_block(u0,u1,-LIP,0,-28,SKIN+4).intersect(box(u0-1,u1+1,-LIP-1,1,-29,SKIN))
    return fuse([wall,floor])

def _bottom_slots(s,j):
    return s.cut(slot(j,14,LENGTH,SW,-1,SKIN+1,90)).cut(floor_slot(j,-LIP,0)).clean()

def span_bottom_end(j):
    """+u end of a bottom span: the outer shell of the wall/floor half-lap."""
    s=_bottom_l(j-10-SHOULDER,j+10-SEAM)
    s=s.cut(box(j-10,j+11,-LEAF,PAD_TOP+1,-29,LEAF))
    return _bottom_slots(s,j)

def corner_bottom_end(j):
    """Station end of a corner's lower arm: the inner shell of the half-lap."""
    s=_bottom_l(j-10+SEAM,j+10+SHOULDER)
    s=s.cut(box(j-11,j+10,-LIP-1,PAD_TOP+1,LEAF,SKIN+1)).cut(box(j-11,j+10,-LIP-1,-LEAF,-29,SKIN+1))
    return _bottom_slots(s,j)

def station_liner(u):
    """Loose t1 L liner under a wall/floor bracket: a plain pad, it enters no sheet gap."""
    wall=rr(u-10,u+10,T,PAD_TOP,-T-1,-T,1.5).cut(slot(u,14,LENGTH,SW,-T-2,-T+1,90))
    floor=floor_block(u-10,u+10,T,T+1,-28,2).intersect(box(u-11,u+11,T,T+1,-29,-T)).cut(floor_slot(u,T,T+1))
    return fuse([wall,floor])

def body_nylon():
    out=[];corner=defaultdict(list)
    floor_clear=world(panel_blank('floor',True),'floor')
    for f in ('front','back','right','left'):
        j=jstation(f);a=width(f)/2+N1
        for kind in ('top','bottom'):
            end=span_top_end(j) if kind=='top' else span_bottom_end(j)
            base=top_profile(-(j-10),j-10,True) if kind=='top' else fuse([bottom_profile(-(j-10),j-10),gap_rib(-(j-10),j-10)])
            s=world(fuse([base,end,mirror_u(end)]),f)
            if kind=='bottom':s=s.cut(floor_clear)
            push=[0,0,1] if kind=='top' else list(FACES[f][3])
            out.append(part(f'body-{kind}-{f}',s.clean(),FACES[f][4]+(' 上辺中央' if kind=='top' else ' 下辺中央'),'span',
                note=(f'上から真下へ押し込む。外皮{SKIN:g}mm。端は外側の重ね耳＋内側の耳。上端のネジ穴は丸穴Ø5.5。' if kind=='top'
                      else f'外側から水平に押し当てる。外皮{SKIN:g}mm＋底面の折り返し{LIP:g}mm。底板は折り返しとリブ（0.8mm）の間の溝に入り、壁板はリブに載る。'),
                explode=[v*1.2 for v in push],face=f,kind=kind,install_direction=[-v for v in push]))
            for sign in (-1,1):
                arm=top_profile(j+10,a,False) if kind=='top' else bottom_profile(j+10,a)
                e=corner_top_end(j) if kind=='top' else corner_bottom_end(j)
                extra=[] if kind=='top' else [gap_rib(j-10+SEAM,width(f)/2)]
                if f in ('right','left'):extra+=side_groove(j,kind)
                s=fuse([arm,e]+extra)
                if sign<0:s=mirror_u(s)
                corner[corner_key(f,sign)].append(world(s,f))
    for sx in (-1,1):
        for sy in (-1,1):
            xx=sorted((sx*(W/2+N0),sx*(W/2+N1)));yy=sorted((sy*(D/2+N0),sy*(D/2+N1)))
            ix=sorted((sx*(W/2-COVER),sx*(W/2+N1)));iy=sorted((sy*(D/2-COVER),sy*(D/2+N1)))
            ss=corner[(sx,sy)]+[box(*xx,*iy,-LIP,H+1),box(*ix,*yy,-LIP,H+1)]
            for f in ('right' if sx>0 else 'left','back' if sy>0 else 'front'):
                for r in panel_rows(f):
                    if r['kind']!='corner':continue
                    pt=worldpoint(f,r['u'],r['v'])
                    if pt[0]*sx<0 or pt[1]*sy<0:continue
                    half=P['hardware']['corner_pad_width']/2
                    pad=rr(r['uc']-half,r['uc']+half,r['vc']-9,r['vc']+9,0,SKIN,1.5)
                    ss.append(world(pad.cut(slot(r['uc'],r['vc'],LENGTH,SW,-1,SKIN+1,0)),f))
            s=fuse(ss)
            for f in FACES:s=s.cut(world(panel_blank(f),f))
            out.append(part(f'body-corner-{sx}-{sy}',s.clean(),f'コーナーガード {sx:+}/{sy:+}','corner',
                note=f'外皮{SKIN:g}mmの一体シェル。側板の端を溝（内側の壁0.8mm）で挟み、側板に沿って差し込む。底板は折り返しとリブの間の溝へ。前後板はリブの上、2つの角の突条の間に収まる。',
                explode=[0,sy*1.6,0],sx=sx,sy=sy,install_direction=[0,-sy,0]))
    return out

def liner_items():
    """Sixteen loose t1 liners: the inside protective layer under the brackets."""
    out=[]
    for f in ('front','back','right','left'):
        for k,u in enumerate(stations(f)):
            out.append(part(f'liner-{f}-{k}',world(station_liner(u),f),'L字ライナー（壁＋底）t1','liner','liner',
                note='L字金具と板の間に敷く独立部品。位置決めの役目はなく、敷くだけ。',
                explode=normal_explode(f,-.5),face=f,liner_kind='station',material='black ASA home-print'))
    for sx in (-1,1):
        for sy in (-1,1):
            fs='right' if sx>0 else 'left';ff='back' if sy>0 else 'front'
            for k,z in enumerate(ZS):
                ss=[]
                for f in (fs,ff):
                    r=next(r for r in panel_rows(f) if r['kind']=='corner' and abs(r['v']-z)<1e-9
                           and worldpoint(f,r['u'],r['v'])[0]*sx>0 and worldpoint(f,r['u'],r['v'])[1]*sy>0)
                    half=P['hardware']['corner_pad_width']/2;sg=math.copysign(1,r['u'])
                    pad=rr(r['uc']-half,r['uc']+half,r['vc']-9,r['vc']+9,-T-1,-T,1.5)
                    pad=pad.cut(slot(r['uc'],r['vc'],LENGTH,SW,-T-2,-T+1,0))
                    edge=XM if f in ('front','back') else YM
                    na,nb=sorted((sg*(edge-1.5),sg*edge))
                    ss += [world(pad,f),world(box(na,nb,r['vc']-9,r['vc']+9,-T-1,-T),f)]
                out.append(part(f'liner-corner-{sx}-{sy}-{k}',fuse(ss),'L字ライナー（縦角）t1','liner','liner',
                    note='縦角のL字金具と板の間に敷く独立部品。位置決めの役目はなく、敷くだけ。',
                    explode=[-sx*.5,-sy*.5,0],sx=sx,sy=sy,liner_kind='corner',material='black ASA home-print'))
    return out

def bracket_items():
    out=[]
    for f in ('front','back','right','left'):
        for k,u in enumerate(stations(f)):
            v=T+1;n=-T-1
            s=fuse([box(u-8,u+8,v,v+20,n-2,n),box(u-8,u+8,v,v+2,n-20,n)])
            s=s.cut(disk(u,v+10,n-3,n+1,2.75))
            s=s.cut(cq.Solid.makeCylinder(2.75,4,cq.Vector(u,v-1,n-10),cq.Vector(0,1,0)))
            out.append(part(f'bracket-{f}-{k}',world(s.clean(),f),'補強L金具 20×20×16 / t2','brackets','bracket',
                            note='既存在庫形状。穴中心10mmは従来の仮定。側面の外側2箇所を±95mmへ移設。',explode=normal_explode(f,.4)))
    for sx in (-1,1):
        for sy in (-1,1):
            xx=sx*(XM-1);yy=sy*(YM-1)
            for k,z in enumerate(ZS):
                xa,xb=sorted((xx,xx-sx*20));ya,yb=sorted((yy,yy-sy*2))
                xc,xd=sorted((xx,xx-sx*2));yc,yd=sorted((yy,yy-sy*20))
                s=fuse([box(xa,xb,ya,yb,z-8,z+8),box(xc,xd,yc,yd,z-8,z+8)])
                s=s.cut(cq.Solid.makeCylinder(2.75,24,cq.Vector(xx-sx*10,yy-12,z),cq.Vector(0,1,0)))
                s=s.cut(cq.Solid.makeCylinder(2.75,24,cq.Vector(xx-12,yy-sy*10,z),cq.Vector(1,0,0)))
                out.append(part(f'bracket-corner-{sx}-{sy}-{k}',s.clean(),'縦角の補強L金具','brackets','bracket'))
    return out

def body_fasteners():
    out=[];stacks=[]
    for f in FACES:
        for r in panel_rows(f):
            kind=r['kind']
            if kind=='rail':continue
            u,v=r['u'],r['v']
            if kind=='corner':u-=math.copysign(1,u)
            elif kind=='lower':v+=1
            elif kind=='upper':v=r['vc']
            elif f=='floor':
                if r['angle']==0:u-=math.copysign(1,u)
                else:v-=math.copysign(1,v)
            upper=kind=='upper';corner=kind=='corner'
            ear=SKIN
            # 3 mm skin + M5x12: only a thin nut is fully engaged on a bracket. Longer screws hit the rail frame at the side corners.
            nut_h=P['hardware']['nut_height'] if upper else P['hardware']['thin_nut_height']
            length=P['hardware']['body_screw_length']
            inner_seat=-3.5 if upper else -4.5
            # At bracketed sites, the old inner washer is integral with its
            # nylon connector. The eight top sites retain their inside washers.
            # No retained bracket, screw, nut or outside washer moves.
            items=[('washer-out',roundwasher(u,v,ear,ear+1),'外側丸ワッシャー Ø15 / Ø5 / t1','washer','washer'),
                   ('head',head(u,v,ear+1,ear+2.4),'外側M5ねじ頭','hardware','fastener'),
                   ('shaft',disk(u,v,ear+1-length,ear+1,2.5),f'M5×{length:g} ねじ軸','hardware','fastener'),
                   ('nut',hexprism(u,v,inner_seat-nut_h,inner_seat,8,30 if corner else 0,2.5),f'内側M5ナット / h{nut_h:g}候補','hardware','fastener')]
            if upper:items.append(('washer-in',roundwasher(u,v,-3.5,-2.5),'上端の内側丸ワッシャー Ø15 / Ø5 / t1','washer','washer'))
            for tag,s,name,cat,role in items:
                multiplier=1.5 if tag in ('head','washer-out') else -.7 if tag in ('nut','washer-in') else 0
                out.append(part(f'{tag}-{r["id"]}',world(s,f),name,cat,role,
                    note=f'{FACES[f][4]} / {kind}。M5×{length:g}、ナット高さ{nut_h}mmは形状確認用。ナットはケース内側。',
                    explode=normal_explode(f,multiplier),face=f,kind=kind,fastener_site=r['id']))
            if upper:inner_owner='body-top-'+f
            elif kind=='lower':inner_owner=f'liner-{f}-{stations(f).index(r["u"])}'
            elif f=='floor':
                if kind=='floor-front':edge_face='front' if r['v']>0 else 'back';su=r['u'] if edge_face=='front' else -r['u']
                else:edge_face='right' if r['u']>0 else 'left';su=-r['v'] if edge_face=='right' else r['v']
                inner_owner=f'liner-{edge_face}-{min(range(len(stations(edge_face))),key=lambda i:abs(stations(edge_face)[i]-su))}'
            else:
                xyz=worldpoint(f,r['u'],r['v']);sx=1 if xyz[0]>0 else -1;sy=1 if xyz[1]>0 else -1
                inner_owner=f'liner-corner-{sx}-{sy}-{ZS.index(r["v"])}'
            stacks.append(dict(id=r['id'],face=f,kind=kind,bolt_axis_uv=[u,v],
                axis_xyz=worldpoint(f,u,v),ear_mm=ear,bearing_n=ear+1,length_mm=length,
                inner_nut_n=[inner_seat-nut_h,inner_seat],nut_height_mm=nut_h,
                projection_mm=inner_seat-nut_h-(ear+1-length),nut_side='inside',
                inner_layer_owner=inner_owner,inner_layer_n=[-2.5,-1.5],
                inner_layer_thickness_mm=1.0,inner_layer='top span ear + loose washer' if upper else 'loose L liner',
                printed_hole='round' if upper else 'slot',sheet_hole='round' if upper else 'slot'))
    return out,stacks

def build_body():
    out=[]
    for f in FACES:
        out.append(part('panel-'+f,world(panel_shape(f),f),FACES[f][4]+' / A5052 t1.5','panels','metal',
                        note=('R11-04と同一。外形229.4×334mm。' if f=='floor' else 'R11-04から上端2箇所を丸穴Ø5.5へ変更。'+('前後板幅224.4mm／壁下端Z2.5mm。' if f in ('front','back') else '壁下端Z2.5mm。')),
                        explode=normal_explode(f,1.8),face=f))
    out += body_nylon()
    out += liner_items()
    out += bracket_items()
    fasteners,stacks=body_fasteners();out+=fasteners
    for sx in (-1,1):
        for sy in (-1,1):
            s=disk(sx*(W/2-20),sy*(D/2-20),-P['feet']['height'],0,P['feet']['diameter']/2)
            out.append(part(f'foot-{sx}-{sy}',s,f"仮ゴム脚 h{P['feet']['height']:g}mm",'guide','foot',note=f"底面の折り返し{LIP:g}＋座金1＋低頭1.4mmを避ける高さ{P['feet']['height']:g}mmの仮設定。",explode=[0,0,-1]))
    removed_center_slots=[]
    if not P['joint_stations']['side_existing_center_retained']:
        removed_center_slots=[hole(f,0.,11.5,90,'lower','removed') for f in ('left','right')]
        removed_center_slots += [hole('floor',sx*(XM-10),0.,0,'floor-side','removed') for sx in (-1,1)]
    removed_hanging_holes=[dict(face=f,uv=list(uv),diameter_mm=4.0)
                           for f,uv in {'floor':(0,0),'front':(0,45),'back':(0,45),'left':(65,26),'right':(65,26)}.items()]
    meta=dict(hole_table=[r for f in FACES for r in panel_rows(f)],hardware_stacks=stacks,
              nylon_parts=12,liner_parts=16,body_fastener_sites=len(stacks),panel_edge_gap_mm=1,
              outer_skin_mm=SKIN,half_lap_leaf_mm=LEAF,gap_rib_mm=P['guard']['gap_rib'],groove_wall_mm=P['guard']['groove_wall'],
              upper_printed_round_hole_mm=SW,upper_printed_round_holes=sum(r['printed_hole']=='round' for r in stacks),
              screw_lengths_mm={f'{l:g}':sum(r['length_mm']==l for r in stacks) for l in sorted({r['length_mm'] for r in stacks})},
              removed_side_slots=[dict(face=f,u=s*126.5,v=11.5) for f in ('left','right') for s in(-1,1)],
              removed_center_slots=removed_center_slots,removed_hanging_holes=removed_hanging_holes,
              dedicated_hanging_hole_count=0,side_lower_clamp_spacing_mm=2*JY,
                            panel_dimensions=dict(floor=[W,D,T],front_back=[W-2*T-2*EDGE_GAP,H-T-EDGE_GAP,T],side=[D,H-T-EDGE_GAP,T]))
    return out,meta
