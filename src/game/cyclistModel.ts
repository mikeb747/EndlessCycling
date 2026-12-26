import * as THREE from 'three';

export interface CyclistModelHandle {
  object: THREE.Group;
  /** dt seconds, cadence rpm, turn -1 (left) to 1 (right), speed m/s */
  update: (dt: number, cadence: number, turn: number, speed: number) => void;
}

interface CyclistLegRig {
  s: number;
  short: THREE.Mesh;
  thigh: THREE.Mesh;
  knee: THREE.Mesh;
  calf: THREE.Mesh;
  sock: THREE.Mesh;
  band: THREE.Mesh;
  shoe: THREE.Mesh;
  sole: THREE.Mesh;
  tab: THREE.Mesh;
  pedal: THREE.Mesh;
  crank: THREE.Mesh;
}

/**
 * Statically bundled TypeScript port of `public/assets/aistudio/cyclist_30f1e77f.js`.
 * Keeps identical geometry, vertex colours, kit accents (`0xf4500f`), merged static
 * sub-meshes, and two-bone leg IK animation without runtime fetch/blob dynamic imports.
 */
export function createCyclist(T: typeof THREE = THREE): CyclistModelHandle {
  const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
  const up = V(0, 1, 0);
  const mats: Record<string, THREE.MeshStandardMaterial> = {};
  const mat = (c: number) =>
    mats[String(c)] ||
    (mats[String(c)] = new T.MeshStandardMaterial({
      color: c,
      roughness: 0.85,
      flatShading: true,
    }));
  const smooth = (c: number) =>
    mats[`s${c}`] ||
    (mats[`s${c}`] = new T.MeshStandardMaterial({
      color: c,
      roughness: 0.85,
    }));

  const ORANGE = 0xf4500f;
  const NAVY = 0x2b3350;
  const SKIN = 0xe8955f;
  const WHITE = 0xf2f2ee;
  const BLACK = 0x17181c;
  const FRAME = 0xf2f2ee;

  const root = new T.Group();
  const lean = new T.Group();
  const front = new T.Group();
  root.add(lean);

  const add = (
    g: THREE.BufferGeometry,
    c: number,
    p?: THREE.Vector3 | null,
    parent: THREE.Object3D = lean
  ): THREE.Mesh => {
    const m = new T.Mesh(g, mat(c));
    if (p) m.position.copy(p);
    parent.add(m);
    return m;
  };

  // tapered tube: radius r0 at a, r1 at b
  const dir = new T.Vector3();
  const place = (m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) => {
    dir.subVectors(b, a);
    const l = dir.length();
    m.position.addVectors(a, b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(up, dir.divideScalar(l));
    m.scale.y = l;
  };
  const tube = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    r0: number,
    r1: number,
    c: number,
    parent?: THREE.Object3D,
    seg = 6
  ) => {
    const m = add(new T.CylinderGeometry(r1, r0, 1, seg), c, null, parent);
    place(m, a, b);
    return m;
  };
  const ball = (
    p: THREE.Vector3,
    r: number,
    c: number,
    sx = 1,
    sy = 1,
    sz = 1,
    parent?: THREE.Object3D
  ) => {
    const m = add(new T.IcosahedronGeometry(r, 1), c, p, parent);
    m.scale.set(sx, sy, sz);
    return m;
  };
  const box = (
    w: number,
    h: number,
    d: number,
    c: number,
    p?: THREE.Vector3,
    parent?: THREE.Object3D
  ) => add(new T.BoxGeometry(w, h, d), c, p, parent);

  // shaped tube of unit length. rings: [t 0..1, width radius, depth radius, depth offset]
  const loft = (
    rings: ReadonlyArray<readonly [number, number, number, number?]>,
    n: number,
    c: number,
    shape: (a: number, t: number) => number = () => 1
  ): THREE.Mesh => {
    const pos: number[] = [];
    const idx: number[] = [];
    rings.forEach(([t, rx, rz, oz = 0]) => {
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2;
        const k = shape(a, t);
        pos.push(Math.sin(a) * rx * k, t - 0.5, Math.cos(a) * rz * k + oz);
      }
    });
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < n; j++) {
        const a = i * n + j;
        const b = i * n + ((j + 1) % n);
        idx.push(a, b, a + n, b, b + n, a + n);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new T.Mesh(g, smooth(c));
    lean.add(m);
    return m;
  };
  const bump = (x: number, w: number) => Math.exp((-x * x) / (w * w));

  // wheels
  const wheel = (parent: THREE.Object3D, p: THREE.Vector3) => {
    const w = new T.Group();
    w.position.copy(p);
    parent.add(w);
    const ring = (r: number, t: number, c: number) => {
      add(new T.TorusGeometry(r, t, 5, 24), c, null, w).rotation.y = Math.PI / 2;
    };
    ring(0.322, 0.018, BLACK);
    const rim = add(
      new T.LatheGeometry(
        [
          [0.246, 0],
          [0.27, -0.014],
          [0.312, -0.017],
          [0.312, 0.017],
          [0.27, 0.014],
          [0.246, 0],
        ].map((q) => new T.Vector2(q[0], q[1])),
        36
      ),
      BLACK,
      null,
      w
    );
    rim.material =
      mats.rim ||
      (mats.rim = new T.MeshStandardMaterial({
        color: 0x0b0c0f,
        roughness: 0.45,
        side: T.DoubleSide,
      }));
    rim.rotation.z = Math.PI / 2;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      tube(V(0, 0, 0), V(0, Math.sin(a) * 0.25, Math.cos(a) * 0.25), 0.004, 0.004, 0x555a63, w, 3);
    }
    tube(V(-0.05, 0, 0), V(0.05, 0, 0), 0.022, 0.022, BLACK, w);
    return w;
  };
  const rearW = wheel(lean, V(0, 0.34, 0.5));
  // cassette: six toothed cogs on the drive side
  [0.078, 0.069, 0.06, 0.051, 0.043, 0.035].forEach((r, i) => {
    const g = new T.CylinderGeometry(r, r, 0.004, 28);
    const pAttr = g.attributes.position;
    for (let j = 0; j < pAttr.count; j++) {
      const x = pAttr.getX(j);
      const z = pAttr.getZ(j);
      if (Math.hypot(x, z) > 0.001 && Math.round(Math.atan2(x, z) / (Math.PI / 14)) & 1) {
        pAttr.setX(j, x * 0.9);
        pAttr.setZ(j, z * 0.9);
      }
    }
    g.computeVertexNormals();
    add(g, i % 2 ? 0x777d86 : 0xb8bec6, V(0.028 + i * 0.0056, 0, 0), rearW).rotation.z =
      Math.PI / 2;
  });

  // steering pivot sits on the head tube
  const pivot = V(0, 0.78, -0.33);
  front.position.copy(pivot);
  lean.add(front);
  const F = (x: number, y: number, z: number) => V(x, y, z).sub(pivot);
  const frontW = wheel(front, F(0, 0.34, -0.5));
  for (const s of [-1, 1]) {
    tube(F(s * 0.045, 0.34, -0.5), F(s * 0.03, 0.68, -0.36), 0.014, 0.022, FRAME, front);
    tube(F(s * 0.02, 0.9, -0.41), F(s * 0.2, 0.9, -0.43), 0.017, 0.017, BLACK, front);
    tube(F(s * 0.2, 0.9, -0.43), F(s * 0.2, 0.89, -0.53), 0.018, 0.018, BLACK, front);
    tube(F(s * 0.2, 0.89, -0.53), F(s * 0.2, 0.78, -0.49), 0.018, 0.018, BLACK, front);
    box(0.035, 0.07, 0.05, BLACK, F(s * 0.2, 0.925, -0.52), front);
  }
  tube(F(0, 0.68, -0.36), F(0, 0.9, -0.41), 0.025, 0.025, FRAME, front);

  // frame
  const bb = V(0, 0.29, 0.08);
  const seat = V(0, 0.78, 0.21);
  const head = V(0, 0.8, -0.34);
  tube(bb, seat, 0.028, 0.024, FRAME);
  tube(bb, V(0, 0.7, -0.35), 0.038, 0.032, FRAME, lean, 12);
  tube(seat, head, 0.022, 0.024, FRAME);
  tube(seat, V(0, 0.93, 0.25), 0.018, 0.018, BLACK);
  for (const s of [-1, 1]) {
    tube(bb, V(s * 0.06, 0.34, 0.5), 0.018, 0.012, FRAME);
    tube(V(0, 0.72, 0.2), V(s * 0.06, 0.34, 0.5), 0.012, 0.01, FRAME);
  }
  box(0.012, 0.09, 0.012, ORANGE, V(0, 0.86, 0.253));
  ball(V(0, 0.93, 0.25), 0.07, BLACK, 1.05, 0.3, 1.9);
  const ringM = add(new T.TorusGeometry(0.095, 0.012, 4, 20), BLACK, V(0.055, 0.29, 0.08));
  ringM.rotation.y = Math.PI / 2;
  tube(V(0.055, 0.385, 0.08), V(0.055, 0.39, 0.5), 0.005, 0.005, BLACK, lean, 3);
  tube(V(0.055, 0.195, 0.08), V(0.055, 0.27, 0.5), 0.005, 0.005, BLACK, lean, 3);

  // torso
  const hip = V(0, 1.02, 0.2);
  const chest = V(0, 1.25, -0.2);
  // back: spine groove and shoulder blades (+z of the loft faces backwards)
  const torso = loft(
    [
      [0, 0.15, 0.1],
      [0.14, 0.138, 0.094],
      [0.28, 0.132, 0.09],
      [0.42, 0.142, 0.095],
      [0.56, 0.162, 0.104],
      [0.68, 0.185, 0.112],
      [0.8, 0.208, 0.115],
      [0.92, 0.22, 0.11],
      [1.02, 0.2, 0.096],
      [1.1, 0.13, 0.072],
      [1.15, 0.06, 0.05],
    ],
    24,
    ORANGE,
    (a, t) => {
      const x = Math.atan2(Math.sin(a), Math.cos(a));
      return (
        1 -
        0.09 * bump(x, 0.22) * (t < 1 ? 1 : 0) +
        0.11 * (bump(x - 0.75, 0.35) + bump(x + 0.75, 0.35)) * bump(t - 0.8, 0.16)
      );
    }
  );
  place(torso, hip, chest);
  const pelvis = add(new T.IcosahedronGeometry(0.148, 3), NAVY, V(0, 1.015, 0.212));
  pelvis.material = smooth(NAVY);
  pelvis.scale.set(0.98, 0.66, 0.86);
  pelvis.rotation.x = -0.5;
  // reflective tabs, laid on the back
  const spine = chest.clone().sub(hip);
  const out = V(0, -spine.z, spine.y).normalize();
  for (const [t, r, flip] of [[0.8, 0.119, 1]] as const) {
    const m = add(
      new T.ConeGeometry(0.032, 0.048, 3),
      0xd8dde2,
      hip.clone().addScaledVector(spine, t).addScaledVector(out, r)
    );
    m.quaternion.setFromUnitVectors(V(0, 0, 1), out);
    m.scale.z = 0.1;
    if (flip) m.rotateZ(Math.PI);
  }
  // arrow on the top of the bib shorts
  {
    pelvis.updateMatrix();
    const nVec = V(0, 0.48, 0.88).normalize();
    const m = add(
      new T.ConeGeometry(0.03, 0.044, 3),
      0xd8dde2,
      V(0, 0, 0.149).applyMatrix4(pelvis.matrix).addScaledVector(nVec, 0.003)
    );
    m.quaternion.setFromUnitVectors(V(0, 0, 1), nVec);
    m.scale.z = 0.1;
  }

  // arms: elbows bent and slightly out
  for (const s of [-1, 1]) {
    const sh = V(s * 0.195, 1.25, -0.215);
    const el = V(s * 0.265, 1.04, -0.3);
    const ha = V(s * 0.2, 0.945, -0.5);
    // one continuous sleeve, so there is no seam to open up
    {
      const c = [
        V(s * 0.11, 1.262, -0.205),
        ...[0.08, 0.22, 0.36, 0.5, 0.64, 0.76].map((t) => sh.clone().lerp(el, t)),
      ];
      const rad = [0.04, 0.06, 0.07, 0.066, 0.06, 0.056, 0.053];
      const nCount = 22;
      const pos: number[] = [];
      const idx: number[] = [];
      let prev = up;
      const qRot = new T.Quaternion();
      // carry each ring's orientation forward so the sleeve doesn't twist
      c.forEach((pt, i) => {
        const tan = c[Math.min(i + 1, c.length - 1)]
          .clone()
          .sub(c[Math.max(i - 1, 0)])
          .normalize();
        qRot.premultiply(new T.Quaternion().setFromUnitVectors(prev, tan));
        prev = tan;
        for (let k = 0; k < nCount; k++) {
          const a = (k / nCount) * Math.PI * 2;
          const v = V(Math.sin(a) * rad[i], 0, Math.cos(a) * rad[i])
            .applyQuaternion(qRot)
            .add(pt);
          pos.push(v.x, v.y, v.z);
        }
      });
      for (let i = 0; i < c.length - 1; i++) {
        for (let k = 0; k < nCount; k++) {
          const a = i * nCount + k;
          const b = i * nCount + ((k + 1) % nCount);
          idx.push(a, b, a + nCount, b, b + nCount, a + nCount);
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      add(g, ORANGE).material = smooth(ORANGE);
    }
    place(
      loft(
        [
          [0, 0.047, 0.047],
          [0.4, 0.049, 0.05],
          [0.75, 0.044, 0.044],
          [1, 0.041, 0.041],
        ],
        22,
        SKIN
      ),
      sh.clone().lerp(el, 0.66),
      el
    );
    add(new T.IcosahedronGeometry(0.042, 2), SKIN, el).material = smooth(SKIN);
    place(
      loft(
        [
          [0, 0.041, 0.041],
          [0.22, 0.05, 0.047],
          [0.45, 0.045, 0.041],
          [0.72, 0.033, 0.03],
          [1, 0.027, 0.025],
        ],
        22,
        SKIN
      ),
      el,
      ha
    );
    ball(ha, 0.04, BLACK, 1, 0.9, 1.3);
  }

  // neck flaring into the upper back
  place(
    loft(
      [
        [0, 0.1, 0.07],
        [0.18, 0.076, 0.064],
        [0.4, 0.057, 0.056],
        [0.7, 0.05, 0.052],
        [1, 0.047, 0.05],
      ],
      24,
      SKIN
    ),
    V(0, 1.255, -0.195),
    V(0, 1.385, -0.31)
  );
  ball(V(0, 1.405, -0.345), 0.09, SKIN);
  ball(V(0, 1.405, -0.315), 0.078, 0x3a241a);

  // helmet: long shell with vent channels and a rear exhaust
  {
    const g = new T.SphereGeometry(1, 32, 14, 0, Math.PI * 2, 0, Math.PI * 0.56).toNonIndexed();
    const pAttr = g.attributes.position;
    const col: number[] = [];
    for (let i = 0; i < pAttr.count; i += 3) {
      let cy = 0;
      for (let j = i; j < i + 3; j++) cy += pAttr.getY(j) / 3;
      const c = new T.Color(cy < -0.05 ? BLACK : WHITE);
      for (let j = 0; j < 3; j++) col.push(c.r, c.g, c.b);
    }
    for (let i = 0; i < pAttr.count; i++) {
      const z = pAttr.getZ(i);
      const y = pAttr.getY(i);
      pAttr.setXYZ(
        i,
        pAttr.getX(i) * 0.112 * (1 - 0.12 * Math.max(0, z)),
        y * 0.105 * (1 - 0.15 * Math.max(0, z)),
        z * (z > 0 ? 0.158 : 0.135)
      );
    }
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const hMesh = new T.Mesh(
      g,
      new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.5,
        flatShading: true,
        side: T.DoubleSide,
      })
    );
    hMesh.position.set(0, 1.45, -0.345);
    hMesh.rotation.x = 0.12;
    lean.add(hMesh);
    // ribbon following the shell from z0 to z1 at constant x
    const strip = (x: number, w: number, z0: number, z1: number, c: number) => {
      const pos: number[] = [];
      const idx: number[] = [];
      const nCount = 14;
      for (let i = 0; i <= nCount; i++) {
        const z = z0 + ((z1 - z0) * i) / nCount;
        for (const dx of [-w / 2, w / 2]) {
          const X = x + dx;
          const y = Math.sqrt(Math.max(0, 1 - X * X - z * z));
          const t = Math.max(0, z);
          pos.push(
            X * 0.112 * (1 - 0.12 * t) * 1.025,
            y * 0.105 * (1 - 0.15 * t) * 1.025,
            z * (z > 0 ? 0.158 : 0.135) * 1.025
          );
        }
        if (i < nCount) {
          const a = i * 2;
          idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
      const sg = new T.BufferGeometry();
      sg.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      sg.setIndex(idx);
      sg.computeVertexNormals();
      const m = add(sg, c, null, hMesh);
      m.material =
        mats[`v${c}`] ||
        (mats[`v${c}`] = new T.MeshStandardMaterial({
          color: c,
          roughness: 0.7,
          side: T.DoubleSide,
        }));
    };
    for (const x of [-0.62, -0.25, 0.25, 0.62]) strip(x, 0.11, -0.6, 0.72, BLACK);
    strip(0, 0.3, 0.82, 0.95, ORANGE);
  }
  for (const s of [-1, 1]) {
    tube(V(s * 0.095, 1.45, -0.32), V(s * 0.055, 1.34, -0.37), 0.006, 0.006, BLACK, lean, 4);
  }

  // legs
  const unit = (r0: number, r1: number, c: number) =>
    add(new T.CylinderGeometry(r1, r0, 1, 12), c);
  const legs: CyclistLegRig[] = [-1, 1].map((s) => ({
    s,
    short: loft(
      [
        [0, 0.03, 0.03],
        [0.07, 0.07, 0.07],
        [0.18, 0.093, 0.097],
        [0.35, 0.094, 0.096],
        [0.6, 0.08, 0.082],
        [0.85, 0.07, 0.07],
        [1, 0.066, 0.066],
      ],
      16,
      NAVY
    ),
    thigh: unit(0.064, 0.05, SKIN),
    knee: ball(V(0, 0, 0), 0.052, SKIN),
    calf: loft(
      [
        [0, 0.05, 0.05],
        [0.1, 0.056, 0.058, -0.006],
        [0.22, 0.064, 0.07, -0.014],
        [0.34, 0.068, 0.074, -0.018],
        [0.46, 0.065, 0.069, -0.016],
        [0.58, 0.055, 0.056, -0.009],
        [0.72, 0.045, 0.046, -0.003],
        [0.86, 0.039, 0.04],
        [1, 0.038, 0.038],
      ],
      20,
      SKIN,
      (a, t) => 1 - 0.14 * bump(Math.atan2(-Math.sin(a), -Math.cos(a)), 0.25) * bump(t - 0.36, 0.2)
    ),
    sock: loft(
      [
        [0, 0.047, 0.05],
        [0.1, 0.047, 0.05],
        [0.45, 0.04, 0.043],
        [0.75, 0.034, 0.036],
        [1, 0.037, 0.042],
      ],
      24,
      WHITE
    ),
    band: loft(
      [
        [0, 0.0495, 0.0525],
        [1, 0.047, 0.05],
      ],
      24,
      ORANGE
    ),
    shoe: loft(
      [
        [0, 0.003, 0.003],
        [0.02, 0.029, 0.032],
        [0.1, 0.043, 0.048],
        [0.3, 0.047, 0.05],
        [0.55, 0.046, 0.036],
        [0.8, 0.043, 0.026],
        [0.95, 0.03, 0.018],
        [1, 0.003, 0.003],
      ],
      24,
      WHITE
    ),
    sole: box(0.078, 0.014, 0.235, BLACK, V(0, 0, 0)),
    tab: box(0.022, 0.045, 0.012, ORANGE, V(0, 0, 0)),
    pedal: box(0.09, 0.02, 0.08, BLACK, V(0, 0, 0)),
    crank: unit(0.014, 0.014, BLACK),
  }));

  // merge everything that never moves within its group into one mesh
  const baked = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.75,
    side: T.DoubleSide,
  });
  const moving = new Set<THREE.Object3D>(
    legs.flatMap((L) => [
      L.short,
      L.thigh,
      L.knee,
      L.calf,
      L.sock,
      L.band,
      L.shoe,
      L.sole,
      L.tab,
      L.pedal,
      L.crank,
    ])
  );

  function merge(group: THREE.Group) {
    group.updateMatrixWorld(true);
    const inv = group.matrixWorld.clone().invert();
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const done: THREE.Mesh[] = [];

    const walk = (o: THREE.Object3D) => {
      for (const c of o.children) {
        if ((c as THREE.Group).isGroup || moving.has(c)) continue;
        const mesh = c as THREE.Mesh;
        if (mesh.isMesh) {
          const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
          const stdMat = mesh.material as THREE.MeshStandardMaterial;
          if (stdMat.flatShading) g.computeVertexNormals();
          g.applyMatrix4(inv.clone().multiply(mesh.matrixWorld));
          const P = g.attributes.position;
          const N = g.attributes.normal;
          const C = g.attributes.color;
          const k = stdMat.color;
          for (let i = 0; i < P.count; i++) {
            pos.push(P.getX(i), P.getY(i), P.getZ(i));
            nor.push(N.getX(i), N.getY(i), N.getZ(i));
            if (C) col.push(C.getX(i), C.getY(i), C.getZ(i));
            else col.push(k.r, k.g, k.b);
          }
          g.dispose();
          done.push(mesh);
        }
        walk(c);
      }
    };
    walk(group);

    for (const m of done) {
      m.parent?.remove(m);
      m.geometry.dispose();
    }
    const mergedGeo = new T.BufferGeometry();
    mergedGeo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    mergedGeo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    mergedGeo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    group.add(new T.Mesh(mergedGeo, baked));
  }
  [rearW, frontW, front, lean].forEach(merge);

  // scratch vectors, reused every frame
  const pedal = V(0, 0, 0);
  const ankle = V(0, 0, 0);
  const hVec = V(0, 0, 0);
  const u = V(0, 0, 0);
  const nVec = V(0, 0, 0);
  const knee = V(0, 0, 0);
  const hem = V(0, 0, 0);
  const top = V(0, 0, 0);
  const p = V(0, 0, 0);
  const q = V(0, 0, 0);
  let angle = 0;

  function pose() {
    for (const L of legs) {
      const a = angle + (L.s > 0 ? 0 : Math.PI);
      pedal.set(L.s * 0.13, bb.y - Math.sin(a) * 0.165, bb.z - Math.cos(a) * 0.165);
      ankle.set(pedal.x, pedal.y + 0.11, pedal.z + 0.06);
      hVec.set(L.s * 0.095, 1.0, 0.2);
      // two-bone IK, knee bends forward
      u.subVectors(ankle, hVec);
      const D = Math.min(u.length(), 0.899);
      u.normalize();
      const t = (0.46 * 0.46 - 0.44 * 0.44 + D * D) / (2 * D);
      const k = Math.sqrt(Math.max(0, 0.46 * 0.46 - t * t));
      nVec.set(0, u.z, -u.y);
      if (nVec.z > 0) nVec.negate();
      nVec.normalize();
      knee.copy(hVec).addScaledVector(u, t).addScaledVector(nVec, k);
      hem.copy(hVec).lerp(knee, 0.75);
      top.copy(knee).lerp(ankle, 0.52);
      p.subVectors(knee, hVec).normalize().multiplyScalar(-0.045).add(hVec);
      place(L.short, p, hem);
      place(L.thigh, hem, knee);
      L.knee.position.copy(knee);
      place(L.calf, knee, top);
      p.subVectors(ankle, top).normalize().multiplyScalar(0.055).add(ankle);
      place(L.sock, top, p);
      p.copy(top).lerp(ankle, 0.09);
      q.copy(top).lerp(ankle, 0.19);
      place(L.band, p, q);
      p.set(pedal.x, pedal.y + 0.066, pedal.z + 0.11);
      q.set(pedal.x, pedal.y + 0.04, pedal.z - 0.13);
      place(L.shoe, p, q);
      L.sole.position.set(pedal.x, pedal.y + 0.018, pedal.z - 0.012);
      L.tab.position.set(pedal.x, pedal.y + 0.078, pedal.z + 0.112);
      L.pedal.position.copy(pedal);
      p.set(L.s * 0.07, bb.y, bb.z);
      q.set(L.s * 0.07, pedal.y, pedal.z);
      place(L.crank, p, q);
    }
  }
  pose();

  return {
    object: root,
    update(dt: number, cadence: number, turn: number, speed: number) {
      angle += ((dt * cadence) / 60) * Math.PI * 2;
      root.rotation.y = (-turn * Math.PI) / 9; // 20 degrees
      lean.rotation.z = -turn * 0.2;
      front.rotation.y = -turn * 0.12;
      rearW.rotation.x -= (speed / 0.34) * dt;
      frontW.rotation.x -= (speed / 0.34) * dt;
      pose();
    },
  };
}
