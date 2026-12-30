import { Skia } from '@shopify/react-native-skia';

/**
 * Every liquid surface (FAB, dock, card, orb, spark) in one draw call.
 *
 * Colours are the app's own (`paper.color`): cool neutrals, cobalt only on the charging ring, danger while cancelling.
 *
 * U[0] shell  cx, cy, w/2, h/2        U[5] spark radius, ring radius, ring opacity, arm progress
 * U[1] shell  radius, glass, red, neck U[6] wave left x, wave opacity, suck, fall
 * U[2] orb    x, y, r, dark           U[7] wave scroll, think, pixel ratio, -
 * U[3] orb    plasma, level, t, glow  U[8] arm ring opacity, cancel armed, -, -
 * U[4] orb stretch x, y, spark x, y   W    voice samples, newest first
 */
export const LIQUID_SKSL = `
uniform float4 U[9];
uniform float4 W[10];
const vec3 INK=vec3(.969,.980,1.);       /* textPrimary, fabFill */
const vec3 ICE=vec3(.808,.859,.933);     /* icon */
const vec3 MIST=vec3(.529,.600,.706);    /* textTertiary */
const vec3 SLATE=vec3(.106,.145,.212);   /* control */
const vec3 GLASS_HI=vec3(.094,.129,.184);/* surfaceSolid */
const vec3 GLASS_LO=vec3(.059,.090,.141);/* menu */
const vec3 COBALT=vec3(.220,.659,1.);    /* accentCobalt */
const vec3 DANGER=vec3(1.,.490,.431);    /* danger */
float box(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return min(max(q.x,q.y),0.)+length(max(q,0.))-r;}
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
vec3 plasma(vec2 q,float t,float lv,float red){
  q*=1.25-.25*lv;
  for(int i=1;i<4;i++){float f=float(i);q+=vec2(sin(q.y*1.6*f+t*1.1),cos(q.x*1.4*f-t*.9))*(.62+.25*lv)/f;}
  float f=.5+.5*sin(q.x+q.y),g=.5+.5*sin(q.y*1.4-q.x+t*.7);
  vec3 c=mix(SLATE,MIST,(.7*f+.3*g)*(.42+.4*lv));
  return mix(c,DANGER*(.42+.2*f),red);}
void over(inout vec4 a,vec3 c,float k){a=vec4(c*k,k)+a*(1.-k);}
/* 40 voice samples packed in 10 vec4. SkSL only allows constant indices, hence the loop */
float sampleWave(float i){float4 q=float4(0.);float c=floor(i/4.);
  for(int j=0;j<10;j++){if(float(j)==c)q=W[j];}
  float m=i-c*4.;return m<.5?q.x:m<1.5?q.y:m<2.5?q.z:q.w;}
half4 main(float2 p){
  float S=U[7].z;
  vec2 sc=U[0].xy,hs=max(U[0].zw,vec2(1.));float gs=U[1].y,red=U[1].z,k=max(U[1].w,.01);
  vec2 O=U[2].xy;float R=U[2].z,dk=U[2].w,pl=U[3].x,lv=U[3].y,t=U[3].z,glow=U[3].w;
  float dS=box(p-sc,hs,min(U[1].x,min(hs.x,hs.y)));
  vec2 v=p-O,sv=U[4].xy;float sa=length(sv);
  if(sa>.004){vec2 n=sv/sa;float al=dot(v,n);v=n*al/(1.+sa)+(v-n*al)*(1.+sa*.6);}
  float lo=length(v),dO=lo-R;
  float h=max(k-abs(dS-dO),0.)/k,d=min(dS,dO)-h*h*k*.25;
  vec4 a=vec4(0);
  vec3 lit=mix(ICE*.45,DANGER,red),charge=mix(COBALT,DANGER,red);
  float far=smoothstep(128.,24.,max(dO,0.));
  /* light in the air */
  float g=glow*(.22+.78*lv)*exp(-max(dO,0.)/(30.+34.*lv))*far*.8+glow*.20*exp(-max(d,0.)/9.);
  a+=vec4(lit*g,g*.45);
  float rg=lo-U[5].y;a+=vec4(mix(lit,INK,.45),.3)*exp(-rg*rg/(2.+U[5].y*.05))*U[5].z*far;
  /* light orbiting the rim while thinking */
  float th=U[7].y,orb=0.;
  if(th>.01){vec2 e=(p-sc)/hs;float an=atan(e.y,e.x);
    orb=(pow(.5+.5*cos(an-t*2.6),14.)+.7*pow(.5+.5*cos(an-t*2.6+3.1416),14.))*th;
    a+=vec4(mix(lit,ICE,.35)*.55,.2)*orb*exp(-max(d,0.)/8.);}
  vec3 pc=vec3(0);if(pl>.01&&dO<max(k,24.))pc=plasma(v/R,t,lv,red*.8+U[8].y*.2);
  vec3 flat_=mix(INK,SLATE,dk);
  /* shell + neck */
  float cs=clamp(.5-d*S,0.,1.);
  if(cs>0.){
    float y=clamp((p.y-sc.y)/hs.y*.5+.5,0.,1.);
    vec3 gc=mix(GLASS_HI,GLASS_LO,y);
    gc=mix(gc,DANGER*.32,red*.85);
    float spill=pl*exp(-max(dO,0.)/(26.+60.*lv))*(.16+.6*lv);gc+=lit*spill*.75;
    /* voice: bars are born at the orb and scroll away from it */
    if(U[6].y>.01&&dS<0.){
      float pit=7.2*(1.-.93*U[6].z),xr=O.x-(R+8.)*(1.-U[6].z),ix=(xr-p.x)/pit-U[7].x,i=floor(ix);
      if(i>=-1.&&i<40.&&p.x<xr){float am=i<0.?0.:sampleWave(i),age=i+.5+U[7].x;
        float hh=1.5+am*20.*smoothstep(0.,2.6,age),bx=xr-age*pit;
        float fl=U[6].w;float by=p.y-mix(sc.y,O.y,smoothstep(0.,.6,U[6].z))-fl*fl*(26.+30.*hash(vec2(i,3.)));hh*=1.-.75*U[6].z;
        float b=box(vec2(p.x-bx,by),vec2(1.5,hh),1.5);
        float al=clamp(.5-b*S,0.,1.)*U[6].y*(1.-fl)*smoothstep(U[6].x,U[6].x+46.,bx);
        float near=exp(-(xr-bx)/70.);
        gc=mix(gc,mix(ICE,INK,near),al*(.42+.58*near));
        gc+=lit*exp(-max(b,0.)/5.)*near*am*.38*U[6].y*(1.-fl);}}
    /* glass rim: lit from above, and by the orb */
    float rim=exp(-abs(d+.8)/.8);
    gc+=rim*(ICE*.24*(1.-.75*y)+lit*(.12+spill)*.9*max(pl,th*.5))+rim*orb*ICE;
    vec3 c=mix(INK,gc,gs);
    float w=smoothstep(-5.,9.,dS-dO)*step(-1.,dS+4.);
    c=mix(c,mix(flat_,pc,min(pl*1.2,1.)),w);
    over(a,c,cs*mix(1.,.965,gs*(1.-w)));}
  /* orb */
  float co=clamp(.5-dO*S,0.,1.);
  if(gs*pl>.01){float hl=smoothstep(3.+15.*lv,0.,dO)*step(0.,dO)*gs*pl;a+=vec4(lit*hl*(.18+.35*lv),hl*.12);}
  if(co>0.){
    vec3 c=flat_;
    if(pl>.01){float rr=lo/R;
      vec3 q=pc;q+=pow(rr,5.)*mix(ICE,DANGER,red)*.3;                                   /* fresnel */
      q+=smoothstep(.42,0.,length(v/R-vec2(-.34,-.46)))*.1;                             /* key light */
      q*=1.-.22*smoothstep(.2,1.,(v.y/R))*(1.-rr*.4);
      float e=rr+.09*sin(atan(v.y,v.x)*3.+t*3.)*(1.-pl);
      c=mix(c,q,smoothstep(0.,.22,pl*1.35-e));}
    over(a,c,co);}
  /* charging ring */
  if(U[8].x>.01){float q=abs(lo-34.)-1.4,an=fract(atan(v.x,-v.y)/6.28318);
    float m=clamp(.5-q*S,0.,1.)*step(an,U[5].w);
    a+=vec4(charge,.6)*(m*.95+exp(-max(q,0.)/3.5)*step(an,U[5].w)*.3)*U[8].x;}
  /* spark */
  if(U[5].x>.05){vec2 q=p-U[4].zw;float l=length(q),r=U[5].x;
    float gs=exp(-max(l-r,0.)/(r*1.5))*.55*smoothstep(60.,20.,l);a+=vec4(lit*gs,gs*.4);
    over(a,mix(ICE,INK,smoothstep(r,0.,l)),clamp(.5-(l-r)*S,0.,1.));}
  a.rgb+=(hash(p*S)-.5)/255.*step(.002,a.a);
  a=clamp(a,0.,1.);a.a=max(a.a,max(a.r,max(a.g,a.b)));return half4(a);}
`;

const effect = Skia.RuntimeEffect.Make(LIQUID_SKSL);
if (!effect) throw new Error('LiquidFab: shader failed to compile');
export const liquidEffect = effect;
