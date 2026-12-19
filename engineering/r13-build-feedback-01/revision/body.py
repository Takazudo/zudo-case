"""7U40 R13 body: thick outside shells with panel grooves, half-lap station joints, loose washers.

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
SHIFT=2.5+P['slots']['center_shift_inward_from_r12']
TRIM=P['guard']['tab_trim_inward_end']
BRACKET_BORE=P['joint_stations']['bracket_bore_from_bend']
LOWER_Z=P['joint_stations']['side_center_lower_z']
EDGE_GAP=P['locators']['panel_edge_gap']

def stations(f):
    if f in ('front','back'):return [-JX,JX]
    return [-JY,JY]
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
    uc,vc=u+SHIFT*du,v+SHIFT*dv
    return dict(face=f,u=u,v=v,uc=uc,vc=vc,angle=ang,kind=kind,status=status,
                length=None if ang is None else LENGTH,width=SW,
                inward=[du,dv],old_length=None if ang is None else P['slots']['old_length'],
                inward_end_preserved=ang is not None)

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
        if not short:rows.append(hole(f,0.,LOWER_Z,None,'center','new-round'))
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
# R13 printed guards.  Every piece goes on with one straight push and the
# screws do the holding.  Station joints are flush half-laps (two equal leaves
# inside the skin); the corner leaf lies under the span leaf, so the build
# order is "corners first, underlapping side half before the overlapping half".
#
# Grooves (user decision 2026-12-06: the R11-04 panel grooves were convenient
# in the real build): the guards, not the washers, set the sheet spacing.  A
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
EAR_LOW=64.0+TRIM                  # lower end of the upper station plaque
PAD_TOP=28.0-TRIM                  # upper end of the lower station plaque
TOP_HOLE_V=UPPER_Z             # upper screw axis, unchanged from R11-04
FENCE=(-GAP-T-WALL,-GAP-T)    # inside top fence, lid datum (-2.6 .. -1.6)
_C=(EDGE_GAP-P['guard']['gap_rib'])/2
RIB_V=(T+_C,T+EDGE_GAP-_C)    # rib in the floor-to-wall gap (Z 1.6 .. 2.4)
_C=(EDGE_GAP-P['guard']['groove_wall'])/2
FIN_N=(-T-EDGE_GAP+_C,-T-_C)  # groove wall inside a side sheet; also clears the gap at a front/back sheet end
GROOVE_FROM=10.5              # groove walls start this far outside a station centre, clear of washer and ear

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

def floor_slot(u,v0,v1,center_n=-(T+10+SHIFT)):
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
    floor=floor_block(u0,u1,-LIP,0,-PAD_TOP,SKIN+4).intersect(box(u0-1,u1+1,-LIP-1,1,-29,SKIN))
    return fuse([wall,floor])

def _bottom_slots(s,j):
    return s.cut(slot(j,T+10+SHIFT,LENGTH,SW,-1,SKIN+1,90)).cut(floor_slot(j,-LIP,0)).clean()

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

def side_halves(j,kind,end):
    """Handed center lap on the outside only. Each half has a closed M5 hole.
    The -u half goes on first. The lip and top cap meet at a butt seam.
    The second rib stops before the first leaf so it can slide in horizontally.
    """
    top=kind=='top'
    z=MOUNT_Z if top else LOWER_Z
    low,high=(z-(UPPER_Z-EAR_LOW),H) if top else (0,PAD_TOP)
    mid=P['guard']['lap_half_width']
    for sign in (-1,1):
        first=sign<0
        a,b=sorted([sign*SEAM/2,sign*(j-10)])
        pieces=[mirror_u(end) if first else end]
        # Shoulder, then one leaf across the center. The structural edge band
        # stops at the shoulder so neither it nor the opposite leaf fills the bore.
        u0,u1=sorted([sign*mid,sign*(j-10)])
        if top:
            # The second leaf slides down from above. Put the cap seam at
            # its edge so the first cap cannot trap it during that stroke.
            if first:b=-mid
            else:a=-mid+SEAM
            pieces.extend([box(u0,u1,H-COVER,H,N0,N1),box(a,b,H,H+1,FENCE[0],N1),
                           box(a,b,H-COVER,H,*FENCE)])
        else:
            pieces.extend([box(u0,u1,0,COVER,N0,N1),box(a,b,-LIP,0,-7.5,N1),
                           gap_rib(a if first else mid+SEAM,b)])
        # Rounded free corners. A cap/lip connects the tabs over their full root.
        x0,x1=(-mid-SHOULDER,mid-SEAM) if first else (-mid+SEAM,mid+SHOULDER)
        tab=rr(x0,x1,low if top else low-3, high+3 if top else high,0,SKIN)
        tab=tab.intersect(box(x0-1,x1+1,low,high,-1,SKIN+1))
        if first:tab=tab.cut(box(-mid,mid+1,low-1,high+1,LEAF,SKIN+1))
        else:tab=tab.cut(box(-mid-1,mid,low-1,high+1,-1,LEAF))
        shape=fuse(pieces+[tab]).cut(disk(0,z,-1,SKIN+1,SW/2)).clean()
        yield ('under' if first else 'over'),shape


def corner_land(sx,sy):
    feet=P['feet']
    x,y=sx*(W/2-feet['center_inset']),sy*(D/2-feet['center_inset'])
    h=feet['pad_width']/2
    # Fill the underside corner to the lip face, then project the flat seat
    # below the washer/head. Only polymer below Z0 is added.
    return rr(x-h,x+h,y-h,y+h,-LIP-feet['pad_extension'],0,2)


def corner_pad(r,n0,n1):
    # Keep the edge end of the old 24 mm pad fixed. Trim only its inboard end.
    q=math.copysign(1,r['u'])
    half=P['hardware']['corner_pad_width']/2
    old=r['u']-q*2.5
    lo,hi=sorted((old+q*half,old-q*(half-TRIM)))
    return rr(lo,hi,r['vc']-9,r['vc']+9,n0,n1,1.5).cut(
        slot(r['uc'],r['vc'],LENGTH,SW,n0-1,n1+1,0))


def body_nylon():
    out=[];corner=defaultdict(list)
    floor_clear=world(panel_blank('floor',True),'floor')
    for f in ('front','back','right','left'):
        j=jstation(f);a=width(f)/2+N1
        for kind in ('top','bottom'):
            end=span_top_end(j) if kind=='top' else span_bottom_end(j)
            if f in ('left','right'):
                spans=side_halves(j,kind,end)
            else:
                base=top_profile(-(j-10),j-10,True) if kind=='top' else fuse([bottom_profile(-(j-10),j-10),gap_rib(-(j-10),j-10)])
                spans=[('',fuse([base,end,mirror_u(end)]))]
            for half,local in spans:
                s=world(local,f)
                if kind=='bottom':s=s.cut(floor_clear)
                push=[0,0,1] if kind=='top' else list(FACES[f][3])
                label={'under':'・下重ね（先）','over':'・上重ね（後）','':''}[half]
                note=('上から真下へ。' if kind=='top' else '外側から水平に。')+('中央はレールと共締め。内側は8mmスペーサー。' if half and kind=='top' else '中央は側板の丸穴だけで固定。底板に追加穴なし。' if half else '前後の辺は一体。')
                out.append(part(f'body-{kind}-{f}'+('-'+half if half else ''),s.clean(),FACES[f][4]+(' 上辺' if kind=='top' else ' 下辺')+label,'span',
                    note=note,explode=[v*1.2 for v in push],face=f,kind=kind,half=half,install_direction=[-v for v in push]))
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
            ss=corner[(sx,sy)]+[corner_land(sx,sy),box(*xx,*iy,-LIP,H+1),box(*ix,*yy,-LIP,H+1)]
            for f in ('right' if sx>0 else 'left','back' if sy>0 else 'front'):
                for r in panel_rows(f):
                    if r['kind']!='corner':continue
                    pt=worldpoint(f,r['u'],r['v'])
                    if pt[0]*sx<0 or pt[1]*sy<0:continue
                    ss.append(world(corner_pad(r,0,SKIN),f))
            s=fuse(ss)
            for f in FACES:s=s.cut(world(panel_blank(f),f))
            out.append(part(f'body-corner-{sx}-{sy}',s.clean(),f'コーナーガード {sx:+}/{sy:+}','corner',
                note=f'外皮{SKIN:g}mmの一体シェル。側板の端を溝（内側の壁0.8mm）で挟み、側板に沿って差し込む。底板は折り返しとリブの間の溝へ。前後板はリブの上、2つの角の突条の間に収まる。',
                explode=[0,sy*1.6,0],sx=sx,sy=sy,install_direction=[0,-sy,0]))
    return out

def bracket_items():
    out=[]
    for f in ('front','back','right','left'):
        for k,u in enumerate(stations(f)):
            v=T+1;n=-T-1
            s=fuse([box(u-8,u+8,v,v+20,n-2,n),box(u-8,u+8,v,v+2,n-20,n)])
            s=s.cut(disk(u,v+BRACKET_BORE,n-3,n+1,2.75))
            s=s.cut(cq.Solid.makeCylinder(2.75,4,cq.Vector(u,v-1,n-BRACKET_BORE),cq.Vector(0,1,0)))
            out.append(part(f'bracket-{f}-{k}',world(s.clean(),f),'補強L金具 20×20×16 / t2','brackets','bracket',
                            note='穴中心は短縮した長穴に合わせた仮値。実金具を照合すること。',explode=normal_explode(f,.4)))
    for sx in (-1,1):
        for sy in (-1,1):
            xx=sx*(XM-1);yy=sy*(YM-1)
            for k,z in enumerate(ZS):
                xa,xb=sorted((xx,xx-sx*20));ya,yb=sorted((yy,yy-sy*2))
                xc,xd=sorted((xx,xx-sx*2));yc,yd=sorted((yy,yy-sy*20))
                s=fuse([box(xa,xb,ya,yb,z-8,z+8),box(xc,xd,yc,yd,z-8,z+8)])
                s=s.cut(cq.Solid.makeCylinder(2.75,24,cq.Vector(xx-sx*BRACKET_BORE,yy-12,z),cq.Vector(0,1,0)))
                s=s.cut(cq.Solid.makeCylinder(2.75,24,cq.Vector(xx-12,yy-sy*BRACKET_BORE,z),cq.Vector(1,0,0)))
                out.append(part(f'bracket-corner-{sx}-{sy}-{k}',s.clean(),'縦角の補強L金具','brackets','bracket'))
    return out

def body_fasteners():
    out=[];stacks=[]
    for f in FACES:
        for r in panel_rows(f):
            kind=r['kind']
            if kind=='rail':continue
            u,v=r['u'],r['v']
            if r['angle'] is not None:
                shift=1+BRACKET_BORE-10
                u+=r['inward'][0]*shift
                v+=r['inward'][1]*shift
            upper=kind=='upper';corner=kind=='corner'
            short=kind=='center' or (upper and f in ('left','right'))
            inner_washer=upper and not short
            hw=P['hardware']
            nut_h=hw['normal_nut_height' if short else 'nylon_lock_nut_height']
            length=hw['side_guard_length' if short else 'front_back_upper_length' if upper else 'bracket_length']
            ear=SKIN
            inner_seat=(-2.5-inner_washer) if upper else -T if kind=='center' else -4.5
            outer_seat=ear+P['washers']['thickness']
            # On vertical corners keep the nylon collar out of the PCB clearance.
            reverse=corner
            seat,sgn=(inner_seat,-1) if reverse else (outer_seat,1)
            nut_seat=outer_seat if reverse else inner_seat
            nut_range=sorted((nut_seat,nut_seat-sgn*nut_h))
            shaft=sorted((seat,seat-sgn*length))
            bolt_head=head(u,v,seat,seat+hw['body_head_height'])
            if reverse:bolt_head=bolt_head.mirror('XY',(0,0,seat))
            nut_name='通常ナット' if short else 'ナイロンロックナット'
            items=[('washer-out',roundwasher(u,v,ear,outer_seat),'外側丸ワッシャー Ø15 / Ø5 / t1','washer','washer'),
                   ('head',bolt_head,('内側' if reverse else '外側')+'M5低頭ねじ','hardware','fastener'),
                   ('shaft',disk(u,v,*shaft,2.5),f'M5×{length:g} ねじ軸','hardware','fastener'),
                   ('nut',hexprism(u,v,*nut_range,8,30 if corner else 0,2.5),f'M5 {nut_name} / h{nut_h:g} 仮','hardware','fastener')]
            if inner_washer:items.append(('washer-in',roundwasher(u,v,-3.5,-2.5),'前後上端の内側丸ワッシャー t1','washer','washer'))
            if r['angle'] is not None:
                items.append(('washer-bracket',roundwasher(u,v,-T-1,-T),'L金具と板の間の丸ワッシャー t1','washer','washer'))
            for tag,s,name,cat,role in items:
                multiplier=1.5 if tag=='washer-out' or (tag=='nut' if reverse else tag in ('head','shaft')) else -.7
                out.append(part(f'{tag}-{r["id"]}',world(s,f),name,cat,role,
                    note=f'{FACES[f][4]} / {kind}。M5×{length:g}、ナット高さ{nut_h}mmは形状確認用。{nut_name}は{"外側" if reverse else "内側"}。',
                    explode=normal_explode(f,multiplier),face=f,kind=kind,nut_side='outside' if reverse else 'inside',fastener_site=r['id']))
            if upper:inner_owner='body-top-'+f+('' if inner_washer else '-under' if r['u']<0 else '-over')
            elif kind=='center':inner_owner='panel-'+f
            else:inner_owner='washer-bracket-'+r['id']
            stacks.append(dict(id=r['id'],face=f,kind=kind,bolt_axis_uv=[u,v],
                axis_xyz=worldpoint(f,u,v),ear_mm=ear,bearing_n=outer_seat,length_mm=length,
                inner_seat=inner_seat,nut_n=nut_range,nut_height_mm=nut_h,
                nut_type='normal' if short else 'nylon-lock',inside_washer=inner_washer,bracket_washer=r['angle'] is not None,
                nominal_overlap_mm=min(nut_h,length-(outer_seat-inner_seat)),
                projection_mm=length-(outer_seat-inner_seat)-nut_h,nut_side='outside' if reverse else 'inside',
                inner_layer_owner=inner_owner,printed_hole='round' if r['angle'] is None else 'slot',
                sheet_hole='round' if r['angle'] is None else 'slot'))
    return out,stacks

def build_body():
    out=[]
    for f in FACES:
        out.append(part('panel-'+f,world(panel_shape(f),f),FACES[f][4]+' / A5052 t1.5','panels','metal',
                        note='長穴は板端側を7mm短縮。'+('中央下の丸穴1個を追加。中央上はレール穴を共用。' if f in ('left','right') else '追加穴なし。'),
                        explode=normal_explode(f,1.8),face=f))
    out += body_nylon()
    out += bracket_items()
    fasteners,stacks=body_fasteners();out+=fasteners
    for sx in (-1,1):
        for sy in (-1,1):
            feet=P['feet']
            z=-LIP-feet['pad_extension']
            s=disk(sx*(W/2-feet['center_inset']),sy*(D/2-feet['center_inset']),z-feet['height'],z,feet['diameter']/2)
            out.append(part(f'foot-{sx}-{sy}',s,f"貼付ゴム脚 h{feet['height']:g}mm（仮）",'guide','foot',
                note='四隅の平らな座に貼付。ゴム脚なしでもねじ頭より0.6mm下。',explode=[0,0,-1]))
    removed_hanging_holes=[dict(face=f,uv=list(uv),diameter_mm=4.0)
                           for f,uv in {'floor':(0,0),'front':(0,45),'back':(0,45),'left':(65,26),'right':(65,26)}.items()]
    meta=dict(hole_table=[r for f in FACES for r in panel_rows(f)],hardware_stacks=stacks,
              nylon_parts=16,bracket_washers=32,body_fastener_sites=len(stacks),panel_edge_gap_mm=1,
              outer_skin_mm=SKIN,half_lap_leaf_mm=LEAF,gap_rib_mm=P['guard']['gap_rib'],groove_wall_mm=P['guard']['groove_wall'],
              upper_printed_round_hole_mm=SW,upper_printed_round_holes=sum(r['kind']=='upper' and r['printed_hole']=='round' for r in stacks),
              screw_lengths_mm={f'{l:g}':sum(r['length_mm']==l for r in stacks) for l in sorted({r['length_mm'] for r in stacks})},
              removed_hanging_holes=removed_hanging_holes,
              dedicated_hanging_hole_count=0,side_lower_clamp_spacing_mm=2*JY,
                            panel_dimensions=dict(floor=[W,D,T],front_back=[W-2*T-2*EDGE_GAP,H-T-EDGE_GAP,T],side=[D,H-T-EDGE_GAP,T]))
    return out,meta
