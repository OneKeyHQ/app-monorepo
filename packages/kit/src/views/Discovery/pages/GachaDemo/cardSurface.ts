// Both the reveal and the inspection use the same soft reflection on the printed surface.
export const cardFinish = `
float2 projectCard(float2 p, float2 tilt) {
  float2 angle = tilt*float2(.32,-.26);
  float sy = sin(angle.x), cy = cos(angle.x);
  float sx = sin(angle.y), cx = cos(angle.y);
  float3 right = float3(cy,0.,-sy);
  float3 down = float3(sy*sx,cx,cy*sx);
  float3 normal = float3(sy*cx,-sx,cy*cx);
  // Intersect the camera ray with the tilted plane, then sample in card coordinates.
  float focal = 1.65;
  float distance = focal*normal.z/(focal*normal.z-dot(normal.xy,p));
  float3 hit = float3(p*distance,focal*(1.-distance));
  return float2(dot(hit,right),dot(hit,down));
}
half4 finishCard(half4 ink, float2 uv, float2 tilt) {
  float amount = smoothstep(.015,.82,length(tilt));
  float2 offset = uv - (.5 + .46*tilt);
  float crosswise = offset.x + .38*offset.y;
  float sheet = exp(-14.*crosswise*crosswise - 3.4*offset.y*offset.y);
  float ridge = exp(-116.*crosswise*crosswise - 6.*offset.y*offset.y);
  float paper = smoothstep(.015,.42,dot(ink.rgb,float3(.26,.56,.18)));
  float gloss = amount*(.19*sheet+.20*ridge)*(.13+.87*paper);
  float3 pearl = mix(float3(.89,.94,1.),float3(1.,.96,.90),smoothstep(-.16,.16,crosswise));
  return half4(ink.rgb+(ink.a-ink.rgb)*gloss*pearl,ink.a);
}
`;

export const cardTiltShader = `
uniform shader cardImage;
uniform float2 imageSize;
uniform float2 viewport;
uniform float2 cardBounds;
uniform float2 tilt;
${cardFinish}
half4 main(float2 xy) {
  float2 p = (xy-viewport*.5)/viewport.x;
  float2 uv = projectCard(p,tilt)*viewport.x/cardBounds+.5;
  return finishCard(cardImage.eval(uv*imageSize),uv,tilt);
}
`;
