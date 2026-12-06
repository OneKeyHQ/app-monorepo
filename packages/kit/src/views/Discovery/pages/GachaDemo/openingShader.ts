import { cardFinish } from './cardSurface';

export const openingShader = `
uniform float2 viewport;
uniform float2 foilSize;
uniform float2 cardSize;
uniform float2 backSize;
uniform shader foilImage;
uniform shader prizeImage;
uniform shader backImage;
uniform float time;
uniform float2 tilt;
${cardFinish}

float2 turn(float2 p, float angle) {
  float c = cos(angle), s = sin(angle);
  return float2(c*p.x-s*p.y, s*p.x+c*p.y);
}
float seam(float x) {
  // A shallow tear caught just below the crimp. Fine burrs follow the cut.
  return .094+.026*x+.002*sin(x*28.)+.0012*sin(x*81.)+.0009*sin(x*189.);
}
float softBox(float2 p, float2 halfSize, float blur) {
  float2 d = abs(p)-halfSize;
  float distance = length(max(d,0.))+min(max(d.x,d.y),0.);
  return 1.-smoothstep(-blur,blur,distance);
}
// Sample one intersection of the viewing ray with the rolled seal.
// Arc length maps back to the original crimp so its ridges turn with the foil.
half4 sealSurface(float2 texel, float angle, float bend, float coverage, float aa) {
  if (coverage <= 0. || texel.y < 0. || texel.y > seam(clamp(texel.x,0.,1.))+aa) return half4(0.);
  half4 ink = foilImage.eval(texel*foilSize);
  float facing = cos(angle);
  float3 normal = float3(-.22*sin(angle),-.975*sin(angle),facing);
  float glint = pow(abs(dot(normal,float3(-.24,-.57,.786))),16.);
  float printed = dot(ink.rgb,float3(.25,.56,.19));
  float3 outer = ink.rgb*(.79+.21*max(facing,0.))+ink.a*glint*.24;
  float3 reflected = reflect(float3(0.,0.,-1.),normal);
  float softLight = smoothstep(-.37,.45,reflected.y);
  float stripLight = exp(-24.*(reflected.y-.65)*(reflected.y-.65));
  float crimp = .032*cos(texel.x*394.)*(1.-smoothstep(.05,.09,texel.y));
  float3 lining = float3(.85,.88,.89)*(ink.a*(.26+.45*softLight+.25*stripLight+crimp)+.18*printed);
  float3 surface = mix(outer,lining,smoothstep(-.08,.08,-facing));
  float edge = 1.-smoothstep(0.,.003+aa,abs(texel.y-seam(clamp(texel.x,0.,1.))));
  surface = mix(ink.rgb,surface+ink.a*edge*float3(.55,.58,.57),bend);
  return half4(surface,ink.a)*coverage;
}
// A fixed studio backdrop keeps the light direction consistent across the cut.
float3 studio(float2 p, float reveal) {
  float key = exp(-1.9*dot(p-float2(-.35,-.33),p-float2(-.35,-.33)));
  return mix(float3(.85,.85,.84),float3(.985,.981,.969),.25+.66*key+.09*reveal);
}
half4 main(float2 xy) {
  float t = time;
  float2 p = (xy-.5*viewport)/viewport.x;
  float entry = 1.-pow(1.-clamp(t/1.25,0.,1.),3.);
  float tension = smoothstep(.76,1.43,t);
  float rip = smoothstep(1.32,2.13,t);
  float release = smoothstep(2.06,2.51,t);
  float reveal = smoothstep(2.45,2.72,t);
  float3 col = studio(p,reveal);

  float foilWidth = min(.68,.56*viewport.y/viewport.x*foilSize.x/foilSize.y);
  float foilHeight = foilWidth*foilSize.y/foilSize.x;
  float liftOut = smoothstep(2.53,3.57,t);
  float clearPack = smoothstep(2.65,3.95,t);
  float flip = smoothstep(3.40,4.25,t);
  float hero = smoothstep(3.55,4.49,t);
  float packY = .16+.04*(1.-entry)+(.53*viewport.y/viewport.x+foilHeight*.46)*clearPack;

  // Render the prize first. The wrapper below occludes it until it clears the mouth.
  if (t > 2.50) {
    float packedFit = min(foilWidth*.80/cardSize.x,foilHeight*.75/cardSize.y);
    float finalFit = min(.84/cardSize.x,.65*viewport.y/viewport.x/cardSize.y);
    float2 size = cardSize*mix(packedFit,finalFit,hero);
    float2 center = float2(.008*sin(3.14159*liftOut),mix(.17,-.045,liftOut)+.025*hero);
    // Carry the hero into its inspection pose before the result controls arrive.
    float settle = smoothstep(4.41,5.28,t);
    float restFit = min(.78/cardSize.x,.44*viewport.y/viewport.x/cardSize.y);
    size = mix(size,cardSize*restFit,settle);
    center.y = mix(center.y,-.105*viewport.y/viewport.x,settle);
    float angle = mix(-2.99,.06,flip)-.06*hero;
    float2 q = turn(p-center,.038-.038*hero);
    q = projectCard(q,tilt);
    q /= max(.64,1.+q.x*sin(angle)*.72);
    float side = abs(cos(angle));
    float2 halfSize = .5*size*float2(side,1.);
    float2 uv = q/(size*float2(max(side,.008),1.))+.5;
    col *= 1.-.13*softBox(q-float2(.012,.022),halfSize,.036);
    float coverage = softBox(q,halfSize,.0014);
    float edge = softBox(q-float2(.004*abs(sin(angle)),0.),halfSize,.0014);
    col = mix(col,float3(.52,.52,.50),edge);
    if (coverage > 0.) {
      if (cos(angle) < 0.) {
        float border = min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
        float inset = exp(-420.*abs(border-.034));
        float grain = .5+.5*cos((uv.x*.82+uv.y)*204.);
        float3 reverse = float3(.25,.29,.29)+.018*grain+.085*inset;
        if (backSize.x > 0.) {
          float backFit = min(size.x/backSize.x,size.y/backSize.y);
          half4 photo = backImage.eval((uv-.5)*size/backFit+.5*backSize);
          reverse = reverse*(1.-photo.a)+photo.rgb;
        }
        col = mix(col,reverse,coverage);
      } else {
        half4 face = finishCard(prizeImage.eval(uv*cardSize),uv,float2(-.84,.37)*(1.-hero)+tilt);
        col = col*(1.-face.a*coverage)+face.rgb*coverage;
      }
    }
  }

  if (t < 3.96) {
    float2 size = float2(foilWidth,foilHeight);
    float zoom = .88+.12*entry+.035*tension;
    float yaw = mix(-.65,.07,entry)-.11*tension+.09*release;
    float2 q = turn(p-float2(-.07*(1.-entry),packY),
                    .13*(1.-entry)-.034*tension+.05*release);
    q /= zoom;
    q.x /= cos(yaw)+q.x*sin(yaw)*.5;
    float2 uv = q/size+.5;
    float x = clamp(uv.x,0.,1.);
    float tip = mix(.024,.978,rip);
    float freed = smoothstep(0.,.23,tip-x)*smoothstep(1.32,1.55,t);
    float cut = seam(x);
    float aa = 1./(viewport.x*size.y*zoom);
    float span = smoothstep(.018,.08,x)*(1.-smoothstep(.92,.98,x));
    float belly = sin(3.14159*x)*span;
    // The rear wall recedes as the printed front bows towards the viewer.
    float opening = freed*(1.-liftOut);
    float frontDepth = opening*belly*.032;
    float backDepth = opening*belly*.032;
    float2 bodyUV = uv;
    float strain = exp(-abs(x-tip)*12.)*exp(-abs(uv.y-cut)*11.)*sin(rip*3.14159);
    bodyUV.y += .010*strain-frontDepth*exp(-max(uv.y-cut,0.)*9.);
    float bodyCut = seam(clamp(bodyUV.x,0.,1.));
    half4 body = foilImage.eval(bodyUV*foilSize)*smoothstep(-aa,aa,bodyUV.y-bodyCut);

    // Twist increases away from the attached end. A circular cross-section
    // has two possible visible faces once the foil rolls past its silhouette.
    // Once detached, the strip keeps its sideways momentum and falls under
    // gravity. Undo the departing bag's translation before sampling the strip.
    float flight = max(t-2.13,0.);
    float2 pivot = float2(.50,.055);
    float2 travel = float2(-1.32*flight,flight*(1.35*flight-.44));
    float2 stripPosition = (uv-pivot-travel)*size;
    stripPosition.y += (.53*viewport.y/viewport.x+foilHeight*.46)*clearPack;
    float2 stripUV = turn(stripPosition,1.75*flight)/size+pivot;
    float sx = stripUV.x;
    float stripX = clamp(sx,0.,1.);
    float loose = smoothstep(0.,.27,tip-stripX)*smoothstep(1.32,1.55,t);
    float bend = loose*(.32+.68*(1.-stripX))*(1.-.46*smoothstep(0.,.55,flight));
    sx -= .045*bend;
    float root = seam(clamp(sx,0.,1.));
    float lift = loose*(.018+.088*(1.-stripX));
    float twist = 1.74*bend+.30*release;
    float arc = .015+1.36*bend+.45*release;
    float radius = root/arc;
    float edgeY = root-lift;
    float sine = sin(twist)+(edgeY-stripUV.y)/radius;
    float frontAngle = asin(clamp(sine,-1.,1.));
    float reverseAngle = 3.14159-frontAngle;
    float contour = 1.-smoothstep(1.-aa/radius,1.+aa/radius,abs(sine));
    float2 cap = float2(sx,root-radius*(frontAngle-twist));
    float2 reverse = float2(sx,root-radius*(reverseAngle-twist));
    half4 lid = sealSurface(cap,frontAngle,loose,contour*(1.-smoothstep(root-aa,root+aa,cap.y)),aa);
    half4 turned = sealSurface(reverse,reverseAngle,loose,contour*(1.-smoothstep(root-aa,root+aa,reverse.y)),aa);
    lid = turned+lid*(1.-turned.a);

    float sweep = uv.x+.24*uv.y-mix(-.27,1.35,entry);
    float luminance = dot(body.rgb,float3(.25,.56,.19));
    float spec = exp(-8.*sweep*sweep*12.)*(.12+.29*luminance)*(1.-tension);
    float crease = sin((x-tip)*62.+(uv.y-cut)*23.)*strain*.14;
    float3 wrapper = body.rgb*(.88+.12*entry+crease)+body.a*spec;
    // A soft shadow under the raised seal grounds it against the front wall.
    float z = radius*(cos(twist)-cos(twist+arc));
    float shadowY = edgeY+.9*z;
    float penumbra = .008+.26*z;
    float shadowDistance = (uv.y-shadowY)/penumbra;
    float shadow = exp(-shadowDistance*shadowDistance)*loose*span*(1.-release);
    wrapper *= 1.-.19*shadow;

    float rearY = mix(cut,.094+.026*x,opening)-backDepth;
    // The interior exists only between the rear rim and the printed front lip.
    // Beyond the texture's bottom edge the studio must remain visible.
    float cavity = smoothstep(rearY-aa,rearY+aa,uv.y)
                   *(1.-smoothstep(bodyCut-aa,bodyCut+aa,bodyUV.y))*span*opening;
    float wall = clamp((uv.y-rearY)/max(.003,frontDepth+backDepth),0.,1.);
    float rim = 1.-smoothstep(aa,.003+aa,abs(uv.y-rearY));
    float3 inside = mix(float3(.065,.077,.080),float3(.19,.205,.20),wall);
    col = mix(col,inside+float3(.60,.62,.62)*rim,cavity);
    col = col*(1.-body.a)+wrapper;
    float lip = exp(-abs(bodyUV.y-bodyCut)*300.)*body.a;
    col += float3(.76,.74,.69)*lip*span*freed*(.22+.27*release);
    col = col*(1.-lid.a)+lid.rgb;

    // The last reflection is confined to the freshly cut edge.
    float tipDistance = length((uv-float2(tip,seam(tip)))*float2(1.,size.y/size.x));
    col += float3(.78,.71,.59)*exp(-tipDistance*48.)*body.a*rip;
  }
  float flash = smoothstep(2.42,2.52,t)*(1.-smoothstep(2.52,2.68,t));
  return half4(mix(col,float3(1.),flash),1.);
}
`;
