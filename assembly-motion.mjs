const axes = ['x', 'y', 'z', 'rx', 'ry', 'rz'];
const mix = (a, b, t) => a + (b - a) * t;

export function poseAt(panel, step) {
  return panel.poses.findLast(pose => pose.step <= step) ?? panel.poses[0];
}

export function panelAt(panel, position) {
  const lower = Math.floor(position), upper = Math.ceil(position);
  const a = poseAt(panel, lower), b = poseAt(panel, upper);
  if (a === b) return a;
  const fraction = position - lower;
  // Interpolating the same coefficients on adjacent triangles keeps their shared edge welded.
  if (a.affine && b.affine) return { affine: a.affine.map((value, i) => mix(value, b.affine[i], fraction)) };
  return Object.fromEntries(axes.map(axis => [axis, mix(a[axis] ?? 0, b[axis] ?? 0, fraction)]));
}

export function visibleAt(panel, position) {
  return position >= (panel.visibleFrom ?? 0) && position <= (panel.visibleUntil ?? Infinity);
}

export function assemblyScale(points, width, height, perspective, zoom = 1) {
  const halfWidth=width*.44, halfHeight=height*.44;
  let fit=Infinity;
  // For a projected point s*x*P/(P-s*z), solve once for the largest scale s.
  for (const {x,y,z} of points) {
    const horizontal=Math.abs(x)+halfWidth*z/perspective;
    const vertical=Math.abs(y)+halfHeight*z/perspective;
    if (horizontal>0) fit=Math.min(fit,halfWidth/horizontal);
    if (vertical>0) fit=Math.min(fit,halfHeight/vertical);
    if (z>0) fit=Math.min(fit,.75*perspective/z);
  }
  return Math.max(.001,Number.isFinite(fit)?fit:1)*zoom;
}
