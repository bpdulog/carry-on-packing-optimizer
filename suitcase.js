/* The scene uses estimated shapes and volumes. PackingModel owns all capacity calculations. */
(function () {
  'use strict';

  function gearShape(item) {
    const id = item.id;
    if (/sock/.test(id)) return 'roll';
    if (/pants|shorts|leggings|chinos|trousers/.test(id)) return 'pants';
    if (/puffer|shell|hoodie|cardigan|fleece|blazer/.test(id)) return 'jacket';
    if (/sandal|flip-flop/.test(id)) return 'sandal';
    if (item.category === 'footwear') return 'shoe';
    if (/laptop|tablet|reader/.test(id)) return 'laptop';
    if (/headphones/.test(id)) return 'headphones';
    if (/cable/.test(id)) return 'cable';
    if (/liquid|sunscreen|deodorant|water-bottle/.test(id)) return 'bottles';
    if (/briefs|boxers|underwear|swimsuit/.test(id)) return 'briefs';
    if (/bra$/.test(id)) return 'bra';
    if (/hat|beanie/.test(id)) return 'hat';
    if (/dress$|skirt/.test(id)) return 'dress';
    if (/gloves|tie|camera|earbuds|daypack|power-bank|sunglasses/.test(id)) return id;
    if (item.category === 'clothing') return 'shirt';
    if (item.category === 'tech') return 'charger';
    if (/passport/.test(id)) return 'passport';
    return 'pouch';
  }

  // Divide the floor by estimated footprint. Each stack's area times its height
  // represents its share of bag volume, including repeats and overflow.
  function placeGear(items, capacity, width, depth, rim) {
    const total = items.reduce((sum, item) => sum + item.totalVolumeL, 0);
    if (!total) return [];
    const fill = total / Math.max(capacity, 0.01);
    const coverage = Math.min(1, Math.pow(fill, 0.43));
    const meanHeight = fill / coverage;
    const stacks = items.filter(item => item.totalVolumeL > 0).map(item => {
      const shape = gearShape(item);
      const flat = ['passport', 'laptop', 'sandal', 'cable'].includes(shape);
      const fullness = Math.min(1, Math.sqrt(item.qty) * (flat ? 0.36 : 0.64));
      const relativeHeight = meanHeight + (fullness - 0.7) * Math.min(meanHeight, Math.max(0, 1 - meanHeight));
      return { item, shape, totalVolumeL: item.totalVolumeL / relativeHeight };
    });
    const weights = stacks.reduce((sum, stack) => sum + stack.totalVolumeL, 0);
    const usedWidth = width * Math.sqrt(coverage);
    const usedDepth = depth * Math.sqrt(coverage);
    return PackingModel.layoutSuitcase(stacks, weights, width / depth).map(tile => {
      const { item, shape } = tile.item;
      const w = tile.width * usedWidth;
      const d = tile.height * usedDepth;
      const portrait = ['shoe', 'sandal', 'pants', 'passport', 'dress', 'daypack', 'travel-tie'].includes(shape);
      const turned = portrait ? w > d : w < d * 0.68;
      const fraction = item.totalVolumeL / Math.max(capacity, 0.01);
      const stackHeight = rim * fraction / (coverage * tile.width * tile.height);
      return {
        item, shape, turned, count: Math.min(item.qty, 16),
        stackHeight: Math.min(stackHeight, rim * 2.5),
        x: (tile.x + tile.width / 2) * usedWidth - width / 2,
        z: (tile.y + tile.height / 2 - 0.5) * usedDepth,
        width: (turned ? d : w) * 0.96,
        depth: (turned ? w : d) * 0.96
      };
    });
  }

  window.createSuitcaseScene = function (THREE, host, onFailure) {
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 25);
    const luggage = new THREE.Group();
    const gear = new THREE.Group();
    const buttons = document.createElement('div');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const objects = new Map();
    const departures = new Set();
    const materials = new Map();
    const geometries = new Map();
    const projected = new THREE.Vector3();
    const angle = THREE.MathUtils.degToRad;
    let shell;
    let caseSize = '';
    let frame = 0;
    let width = 1;
    let height = 1;
    let framingPoints = [];
    let view = { yaw: -9, pitch: 39 };

    function texture(draw, repeats) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      draw(canvas.getContext('2d'));
      const map = new THREE.CanvasTexture(canvas);
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.repeat.setScalar(repeats);
      map.colorSpace = THREE.SRGBColorSpace;
      return map;
    }

    const fabric = texture(ctx => {
      ctx.fillStyle = '#fafafa';
      ctx.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 128; y += 4) {
        ctx.fillStyle = '#dedede';
        ctx.fillRect(0, y, 128, 1);
        for (let x = y % 8; x < 128; x += 8) {
          ctx.fillStyle = '#fff';
          ctx.fillRect(x, y, 3, 3);
        }
      }
    }, 1.5);

    const net = texture(ctx => {
      ctx.fillStyle = '#dedbd1';
      ctx.fillRect(0, 0, 128, 128);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#85928a';
      for (let i = -128; i <= 256; i += 32) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 128, 128);
        ctx.moveTo(i, 0);
        ctx.lineTo(i - 128, 128);
        ctx.stroke();
      }
    }, 3);

    let finish = 'matte';
    function material(color) {
      const key = finish + color;
      if (!materials.has(key)) {
        const settings = {
          matte: { roughness: 0.52 },
          metal: { roughness: 0.32, metalness: 0.34 },
          cloth: { roughness: 1, map: fabric, bumpMap: fabric, bumpScale: 0.003 },
          net: { roughness: 0.94, map: net }
        };
        materials.set(key, new THREE.MeshStandardMaterial({ color, ...settings[finish] }));
      }
      return materials.get(key);
    }

    function mesh(parent, geometry, color, x, y, z) {
      const part = new THREE.Mesh(geometry, material(color));
      part.position.set(x, y, z);
      part.castShadow = part.receiveShadow = true;
      parent.add(part);
      return part;
    }

    function outline(w, d, r) {
      const x = w / 2;
      const z = d / 2;
      const path = new THREE.Shape();
      path.moveTo(-x + r, -z);
      path.lineTo(x - r, -z); path.quadraticCurveTo(x, -z, x, -z + r);
      path.lineTo(x, z - r); path.quadraticCurveTo(x, z, x - r, z);
      path.lineTo(-x + r, z); path.quadraticCurveTo(-x, z, -x, z - r);
      path.lineTo(-x, -z + r); path.quadraticCurveTo(-x, -z, -x + r, -z);
      return path;
    }

    function slab(parent, w, h, d, r, color, x = 0, y = 0, z = 0, hole = 0) {
      const key = [w, h, d, r, hole].join('/');
      if (!geometries.has(key)) {
        const shape = outline(w, d, r);
        if (hole) shape.holes.push(new THREE.Path(outline(w - hole * 2, d - hole * 2, r - hole / 2).getPoints(5)));
        const bevel = Math.min(0.022, h * 0.22, r * 0.25);
        const geometry = new THREE.ExtrudeGeometry(shape, {
          depth: h - 2 * bevel, curveSegments: 5, bevelEnabled: true, bevelThickness: bevel,
          bevelSize: bevel, bevelSegments: 2
        });
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(0, bevel, 0);
        if (!hole && parent !== shell && geometries.size < 150) geometries.set(key, geometry);
        else geometry.userData.exclusive = true;
        return mesh(parent, geometry, color, x, y, z);
      }
      return mesh(parent, geometries.get(key), color, x, y, z);
    }

    const sphere = new THREE.SphereGeometry(1, 16, 10);
    function oval(parent, w, h, d, color, x, y, z) {
      const part = mesh(parent, sphere, color, x, y, z);
      part.scale.set(w / 2, h / 2, d / 2);
      return part;
    }

    function arc(parent, radius, tube, sweep, color, x, y, z, rotation = 0) {
      const key = [radius, tube, sweep].join('/');
      if (!geometries.has(key)) geometries.set(key, new THREE.TorusGeometry(radius, tube, 7, 24, sweep));
      const part = mesh(parent, geometries.get(key), color, x, y, z);
      part.rotation.set(-Math.PI / 2, 0, rotation);
      return part;
    }

    const ivory = '#e4dac0';
    const dark = '#25332f';

    function buildPiece(shape, color) {
      const model = new THREE.Group();
      const seam = new THREE.Color(color).multiplyScalar(0.63).getStyle();
      finish = ['camera', 'laptop', 'power-bank', 'charger'].includes(shape) ? 'metal' :
        ['shirt', 'jacket', 'pants', 'briefs', 'roll', 'hat', 'dress', 'pouch', 'daypack'].includes(shape) ? 'cloth' : 'matte';
      if (shape === 'camera') {
        slab(model, 0.9, 0.52, 0.72, 0.09, dark);
        slab(model, 0.88, 0.08, 0.16, 0.04, '#b9c4ca', 0, 0.52, -0.28);
        oval(model, 0.5, 0.45, 0.58, '#869799', 0, 0.64, 0.05);
        oval(model, 0.38, 0.2, 0.43, '#14202c', 0, 0.83, 0.05);
        oval(model, 0.08, 0.05, 0.09, ivory, -0.07, 0.92, 0);
      } else if (shape === 'earbuds') {
        slab(model, 0.90, 0.55, 0.76, 0.27, '#f4efe4');
        for (const x of [-0.19, 0.19]) {
          oval(model, 0.32, 0.17, 0.45, '#a4a5a0', x, 0.55, 0);
          oval(model, 0.26, 0.34, 0.27, '#fffefa', x, 0.68, -0.08);
          slab(model, 0.09, 0.13, 0.24, 0.04, '#fffefa', x, 0.63, 0.10);
          oval(model, 0.08, 0.04, 0.07, dark, x, 0.85, -0.08);
        }
      } else if (shape === 'power-bank') {
        slab(model, 0.93, 0.84, 0.76, 0.13, '#47586a');
        for (let i = 0; i < 4; i++) oval(model, 0.05, 0.04, 0.05, '#a6ffd8', -0.3 + i * 0.10, 0.85, -0.23);
        arc(model, 0.16, 0.02, Math.PI * 2, '#a6b4c0', 0, 0.85, 0);
      } else if (shape === 'hat') {
        oval(model, 0.96, 0.18, 0.89, color, 0, 0.12, 0);
        oval(model, 0.63, 0.43, 0.62, seam, 0, 0.4, 0);
        oval(model, 0.61, 0.68, 0.60, color, 0, 0.59, 0);
      } else if (shape === 'gloves') {
        for (const x of [-0.23, 0.23]) {
          oval(model, 0.36, 0.82, 0.61, color, x, 0.43, 0.07);
          for (let i = 0; i < 4; i++) oval(model, 0.083, 0.56, 0.42, color, x + i * 0.084 - 0.126, 0.37, -0.23);
          slab(model, 0.33, 0.59, 0.16, 0.05, seam, x, 0, 0.35);
        }
      } else if (shape === 'sunglasses' || shape === 'bra') {
        for (const x of [-0.23, 0.23]) {
          oval(model, 0.45, 0.72, 0.6, shape === 'bra' ? color : '#202933', x, 0.43, 0);
          slab(model, 0.05, 0.12, 0.57, 0.02, seam, x * 1.6, 0.12, -0.14);
        }
        slab(model, 0.23, 0.14, 0.06, 0.02, seam, 0, 0.4);
      } else if (shape === 'travel-tie') {
        slab(model, 0.32, 0.67, 0.91, 0.1, color);
        slab(model, 0.36, 0.30, 0.26, 0.08, seam, 0, 0.67, -0.26);
      } else if (shape === 'briefs' || shape === 'dress') {
        const garment = new THREE.CylinderGeometry(0.24, 0.46, 0.72, 24);
        garment.userData.exclusive = true;
        const body = mesh(model, garment, color, 0, 0.46, 0);
        body.rotation.x = shape === 'dress' ? -Math.PI / 2 : Math.PI / 2;
        body.scale.z = 0.94;
        slab(model, shape === 'dress' ? 0.57 : 0.88, 0.72, 0.14, 0.06, seam, 0, 0.06, -0.32);
      } else if (shape === 'shoe' || shape === 'sandal') {
        for (const x of [-0.24, 0.24]) {
          const shoe = new THREE.Group();
          shoe.position.x = x;
          shoe.rotation.y = x > 0 ? Math.PI : 0;
          model.add(shoe);
          slab(shoe, 0.37, 0.16, 0.92, 0.18, '#fff3da');
          if (shape === 'shoe') {
            oval(shoe, 0.39, 0.54, 0.69, color, 0, 0.37, 0.08);
            oval(shoe, 0.36, 0.80, 0.47, color, 0, 0.49, -0.21);
            oval(shoe, 0.25, 0.15, 0.27, dark, 0, 0.83, -0.24);
            oval(shoe, 0.23, 0.20, 0.36, seam, 0, 0.62, 0.04);
            for (let i = 0; i < 4; i++) {
              const lace = slab(shoe, 0.23, 0.04, 0.031, 0.012, ivory, 0, 0.75 - i * 0.028, i * 0.078 - 0.09);
              lace.rotation.y = i % 2 ? 0.24 : -0.24;
            }
          } else {
            slab(shoe, 0.38, 0.25, 0.21, 0.08, color, 0, 0.18, 0.1).rotation.y = -0.19;
          }
        }
      } else if (shape === 'shirt' || shape === 'jacket') {
        slab(model, 0.83, 0.62, 0.90, 0.14, color);
        oval(model, 0.89, 0.48, 0.97, color, 0, 0.56, 0);
        for (const x of [-0.35, 0.35]) {
          const sleeve = oval(model, 0.24, 0.42, 0.57, color, x, 0.60, -0.09);
          sleeve.rotation.y = x * 0.86;
        }
        if (shape === 'jacket') {
          for (const z of [-0.25, -0.05, 0.15, 0.32]) oval(model, 0.73, 0.33, 0.24, color, 0, 0.72, z);
          slab(model, 0.026, 0.04, 0.82, 0.01, dark, 0, 0.89);
          slab(model, 0.064, 0.05, 0.086, 0.015, ivory, 0, 0.93, -0.14);
        } else {
          oval(model, 0.35, 0.14, 0.25, seam, 0, 0.79, -0.29);
          const neck = arc(model, 0.18, 0.033, 2 * Math.PI, color, 0, 0.85, -0.29);
          neck.scale.y = 0.75;
          slab(model, 0.16, 0.045, 0.16, 0.024, seam, 0.19, 0.78, 0.02);
        }
        slab(model, 0.69, 0.05, 0.025, 0.01, seam, 0, 0.64, 0.39);
      } else if (shape === 'pants') {
        slab(model, 0.86, 0.72, 0.94, 0.10, color);
        slab(model, 0.84, 0.10, 0.13, 0.035, seam, 0, 0.72, -0.31);
        slab(model, 0.31, 0.045, 0.25, 0.04, seam, 0.20, 0.73, -0.14);
        slab(model, 0.045, 0.045, 0.66, 0.016, seam, -0.13, 0.73, 0.10);
      } else if (shape === 'roll') {
        for (const x of [-0.23, 0.23]) {
          oval(model, 0.46, 0.93, 0.89, color, x, 0.47, 0);
          oval(model, 0.41, 0.98, 0.25, seam, x, 0.49, 0.02);
        }
      } else if (shape === 'laptop' || shape === 'charger' || shape === 'passport') {
        slab(model, 0.95, 0.52, 0.91, 0.08, dark);
        slab(model, 0.93, 0.38, 0.89, 0.075, color, 0, 0.53);
        if (shape === 'charger') {
          for (const x of [-0.18, 0.10]) slab(model, 0.14, 0.04, 0.065, 0.02, dark, x, 0.92, 0.19);
        } else {
          oval(model, 0.12, 0.06, 0.12, ivory, 0, 0.93, 0);
          if (shape === 'passport') slab(model, 0.32, 0.03, 0.025, 0.01, ivory, 0, 0.93, 0.14);
        }
      } else if (shape === 'headphones' || shape === 'cable') {
        const isCable = shape === 'cable';
        arc(model, 0.35, 0.055, isCable ? Math.PI * 2 : Math.PI, color, 0, 0.49, 0, 0);
        if (isCable) {
          arc(model, 0.24, 0.05, Math.PI * 2, dark, 0, 0.46, 0);
          slab(model, 0.19, 0.35, 0.16, 0.035, ivory, 0.22, 0.39, 0.25);
        } else {
          for (const x of [-0.33, 0.33]) oval(model, 0.28, 0.77, 0.46, dark, x, 0.42, 0.10);
        }
      } else if (shape === 'bottles') {
        for (const [x, tint, length] of [[-0.29, ivory, 0.63], [0, color, 0.73], [0.29, '#c98362', 0.50]]) {
          oval(model, 0.27, 0.75, length, tint, x, 0.41, 0.08);
          slab(model, 0.19, 0.42, 0.17, 0.04, dark, x, 0.22, 0.08 - length / 2);
          slab(model, 0.14, 0.055, 0.13, 0.018, ivory, x, 0.75, 0.08);
        }
      } else {
        slab(model, 0.89, 0.72, 0.87, 0.19, color);
        oval(model, 0.94, 0.40, 0.92, color, 0, 0.65, 0);
        if (shape === 'daypack') {
          arc(model, 0.11, 0.035, Math.PI, dark, 0, 0.40, -0.36);
          slab(model, 0.69, 0.2, 0.35, 0.09, seam, 0, 0.78, 0.16);
        }
        slab(model, 0.72, 0.055, 0.038, 0.012, dark, 0, 0.85, -0.18);
        slab(model, 0.078, 0.075, 0.13, 0.016, ivory, 0.24, 0.88, -0.13);
      }
      finish = 'matte';
      // Normalize each silhouette so stacked pieces touch and the top tracks the rim.
      const bounds = new THREE.Box3().setFromObject(model);
      const modelHeight = bounds.max.y - bounds.min.y;
      const layer = new THREE.Group();
      model.scale.y = 1 / modelHeight;
      model.position.y = -bounds.min.y / modelHeight;
      layer.add(model);
      return layer;
    }

    function disposeExclusive(group) {
      group.traverse((part) => {
        if (part.geometry?.userData.exclusive) part.geometry.dispose();
      });
      group.removeFromParent();
    }

    function buildCase(w, rim) {
      if (shell) disposeExclusive(shell);
      shell = new THREE.Group();
      luggage.add(shell);
      const green = '#31574b';
      const piping = '#748779';
      const lining = '#b9ad96';
      const corner = Math.min(0.21, w / 7);
      slab(shell, w, 0.14, 2, corner, green, 0, -0.15);
      slab(shell, w - 0.13, 0.045, 1.87, corner - 0.03, lining, 0, -0.045);
      slab(shell, w, rim, 2, corner, green, 0, 0, 0, 0.085);
      slab(shell, w + 0.015, 0.033, 2.015, corner, piping, 0, rim - 0.045, 0, 0.05);
      slab(shell, w + 0.016, 0.028, 2.016, corner, dark, 0, 0.035, 0, 0.06);

      const lid = new THREE.Group();
      lid.position.set(0, rim * 0.78, -0.97);
      lid.rotation.x = angle(79);
      shell.add(lid);
      slab(lid, w, 0.09, 1.94, corner, green, 0, -0.05, -0.97);
      slab(lid, w - 0.12, 0.034, 1.82, corner - 0.04, lining, 0, 0.04, -0.97);
      slab(lid, w - 0.035, 0.041, 1.91, corner, piping, 0, 0.046, -0.97, 0.052);
      finish = 'net';
      slab(lid, w * 0.79, 0.024, 1.24, 0.12, '#c8d1c6', 0, 0.079, -1.05);
      finish = 'cloth';
      slab(lid, w * 0.79, 0.031, 1.24, 0.12, '#5a7068', 0, 0.098, -1.05, 0.036);
      for (const sign of [-1, 1]) {
        const strap = slab(shell, Math.hypot(w * 0.81, 1.28), 0.012, 0.072, 0.02, '#647769', 0, 0.008, 0);
        strap.rotation.y = sign * Math.atan2(1.28, w * 0.81);
      }
      finish = 'metal';
      slab(shell, 0.22, 0.028, 0.14, 0.025, dark, 0, 0.02, 0, 0.035);
      finish = 'matte';
      slab(lid, w * 0.75, 0.026, 0.038, 0.013, dark, 0, 0.106, -1.56);
      slab(lid, 0.07, 0.027, 0.12, 0.02, ivory, w * 0.27, 0.133, -1.51);
      for (const x of [-w * 0.3, w * 0.3]) {
        slab(shell, 0.30, 0.16, 0.18, 0.05, dark, x, rim * 0.60, -0.96);
      }
      for (const x of [-w * 0.38, w * 0.38]) {
        for (const z of [-0.82, 0.82]) oval(shell, 0.16, 0.24, 0.25, dark, x, -0.14, z);
      }
      slab(shell, w * 0.25, 0.10, 0.13, 0.05, dark, 0, rim * 0.3, 1.16);
      for (const x of [-w * 0.10, w * 0.10]) {
        slab(shell, 0.10, 0.096, 0.22, 0.04, green, x, rim * 0.3, 1.07);
      }
    }

    scene.add(luggage);
    luggage.add(gear);
    const shade = texture(ctx => {
      const gradient = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
      gradient.addColorStop(0, '#1a2a2266');
      gradient.addColorStop(0.68, '#1a2a2233');
      gradient.addColorStop(1, '#1a2a2200');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
    }, 1);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0.12, -0.27, 0.04);
    scene.add(ground, new THREE.HemisphereLight('#fff7e5', '#a6b6ae', 2.05));
    const key = new THREE.DirectionalLight('#fff1dc', 2.35);
    key.position.set(-4, 7, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.normalBias = 0.025;
    scene.add(key);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.className = 'suitcase-canvas';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    buttons.className = 'suitcase-targets';
    buttons.setAttribute('role', 'group');
    buttons.setAttribute('aria-label', 'Packed gear in the suitcase');

    // The canvas handles pointer hits. Projected buttons provide keyboard access.
    const ray = new THREE.Raycaster();
    const canvas = renderer.domElement;
    const pointer = new THREE.Vector2();
    let hovered = null;
    function pick(event) {
      if (host.classList.contains('is-turning')) return;
      const rect = canvas.getBoundingClientRect();
      pointer.set(2 * (event.clientX - rect.left) / rect.width - 1,
        1 - 2 * (event.clientY - rect.top) / rect.height);
      ray.setFromCamera(pointer, camera);
      let part = ray.intersectObject(luggage, true)[0]?.object;
      while (part && part.parent !== gear) part = part.parent;
      const entry = objects.get(part?.userData.itemId);
      hovered = entry && !entry.removing ? entry : null;
      canvas.draggable = Boolean(hovered);
      canvas.title = hovered?.button.title || '';
      canvas.dataset.id = hovered?.button.dataset.id || '';
      canvas.dataset.source = 'packed';
      canvas.style.cursor = hovered ? 'pointer' : '';
      schedule();
    }
    canvas.addEventListener('pointermove', event => {
      if (!event.buttons) pick(event);
    });
    canvas.addEventListener('pointerdown', pick);
    canvas.addEventListener('pointerleave', () => {
      hovered = null;
      schedule();
    });
    canvas.addEventListener('click', () => hovered?.button.click());

    function animate(node, position, scale, rotation, duration, delay = 0) {
      node.userData.motion = {
        from: node.position.clone(), to: position,
        fromScale: node.scale.clone(), scale, fromAngle: node.rotation.y, rotation,
        started: performance.now() + delay, duration
      };
    }

    const removalDuration = 540;

    function liftOut(node) {
      animate(node, node.position.clone().add(new THREE.Vector3(0, 0.95, 0.45)),
        new THREE.Vector3(0, 0, 0), node.rotation.y + 0.24, removalDuration);
      node.userData.motion.liftingOut = true;
    }

    function move(node, time) {
      const motion = node.userData.motion;
      if (!motion) return false;
      const progress = reducedMotion.matches ? 1 : Math.max(0, Math.min(1, (time - motion.started) / motion.duration));
      const eased = 1 - (1 - progress) ** 3;
      node.position.lerpVectors(motion.from, motion.to, eased);
      // Keep the item full size until it clears the rim.
      const shrink = motion.liftingOut ? Math.max(0, (progress - 0.55) / 0.45) : eased;
      node.scale.lerpVectors(motion.fromScale, motion.scale, shrink);
      node.rotation.y = THREE.MathUtils.lerp(motion.fromAngle, motion.rotation, eased);
      if (progress === 1) delete node.userData.motion;
      return progress < 1;
    }

    function draw(time) {
      frame = 0;
      let moving = false;
      const pitch = angle(90 - view.pitch);
      const yaw = angle(view.yaw + 9) + 0.19;
      camera.position.set(Math.sin(yaw) * Math.cos(pitch) * 8, Math.sin(pitch) * 8, Math.cos(yaw) * Math.cos(pitch) * 8);
      camera.lookAt(0, 0.47, -0.47);
      camera.updateMatrixWorld();
      const bounds = new THREE.Box3();
      for (const point of framingPoints) bounds.expandByPoint(projected.copy(point).applyMatrix4(camera.matrixWorldInverse));
      const span = Math.max((bounds.max.x - bounds.min.x) * height / width, bounds.max.y - bounds.min.y) * 1.16;
      const centerX = (bounds.min.x + bounds.max.x) / 2;
      const centerY = (bounds.min.y + bounds.max.y) / 2;
      camera.left = centerX - span * width / height / 2;
      camera.right = centerX + span * width / height / 2;
      camera.top = centerY + span / 2;
      camera.bottom = centerY - span / 2;
      camera.updateProjectionMatrix();
      objects.forEach((entry, id) => {
        moving = move(entry.group, time) || moving;
        entry.pieces.forEach((piece) => { moving = move(piece, time) || moving; });
        if (entry.removing && !entry.group.userData.motion) {
          disposeExclusive(entry.group);
          objects.delete(id);
          return;
        }
        if (entry.removing) return;
        const active = hovered === entry || entry.button.matches(':focus-visible, [aria-pressed="true"]');
        if (!entry.group.userData.motion) entry.group.position.y = active ? 0.065 : 0;
        projected.copy(entry.group.position);
        projected.y += entry.top;
        projected.project(camera);
        entry.button.style.left = `${(projected.x + 1) * 50}%`;
        entry.button.style.top = `${(1 - projected.y) * 50}%`;
        entry.button.style.zIndex = String(Math.round((1 - projected.z) * 1000));
        const targetSize = THREE.MathUtils.clamp(entry.footprint * height / span * 0.78, 16, 46);
        entry.button.style.setProperty('--gear-target', `${targetSize}px`);
      });
      for (const piece of departures) {
        if (move(piece, time)) {
          moving = true;
        } else {
          departures.delete(piece);
          disposeExclusive(piece);
        }
      }
      renderer.render(scene, camera);
      if (moving) schedule();
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }

    function resize() {
      width = Math.max(1, host.clientWidth);
      height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height, false);
      schedule();
    }

    const palette = ['#507b82', '#c57355', '#c9a270', '#566e90', '#884a46', '#71846c'];
    const colors = new Map(Object.entries({
      'merino-tee': '#729bb6', 'button-shirt': '#f7ecd9', 'merino-hoodie': '#365868',
      'rain-shell': '#d88c41', 'travel-pants': '#b89c7b', 'merino-socks': '#a5b3ac',
      'trail-sneakers': '#759597', 'passport-pouch': '#213957', 'tsa-liquids': '#5aa7a1',
      'laptop-14': '#b4bdc5', 'dopp-dry': '#a35538', daypack: '#517268', underwear: '#596880'
    }));
    let hasRenderedPack = false;

    function update(items, capacity, aspect, depthRatio) {
      const w = aspect * 2;
      const rim = Math.max(0.22, w * depthRatio * 1.25);
      if (caseSize !== `${w}/${rim}`) {
        buildCase(w, rim);
        ground.scale.set(w * 1.48, 3.25, 1);
        caseSize = `${w}/${rim}`;
        framingPoints = [];
        // Bound the lid and base separately to avoid framing the empty space above the base.
        for (const part of shell.children) {
          const { min, max } = new THREE.Box3().setFromObject(part);
          for (const x of [min.x, max.x]) {
            for (const y of [min.y, max.y]) {
              for (const z of [min.z, max.z]) framingPoints.push(new THREE.Vector3(x, y, z));
            }
          }
        }
      }
      const placements = placeGear(items, capacity, w - 0.31, 1.72, rim);
      const next = new Map(placements.map(({ item }) => [item.id, item.qty]));
      const removing = Array.from(objects).some(([id, entry]) =>
        !entry.removing && entry.quantity > (next.get(id) ?? 0));
      const settleDelay = removing ? removalDuration * 0.7 : 0;
      for (const placement of placements) {
        const { item, shape, count, width: w, depth, x, z, turned, stackHeight } = placement;
        const base = 0;
        const color = colors.get(item.id) || palette[Array.from(item.id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length];
        let entry = objects.get(item.id);
        if (!entry) {
          const group = new THREE.Group();
          group.userData.itemId = item.id;
          group.position.set(x, base, z);
          gear.add(group);
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'suitcase-tile suitcase-target';
          button.draggable = true;
          Object.assign(button.dataset, { source: 'packed', act: 'inspect', id: item.id });
          entry = { group, button, pieces: new Map() };
          button.addEventListener('focus', schedule);
          button.addEventListener('blur', schedule);
          button.addEventListener('click', schedule);
          objects.set(item.id, entry);
        }
        if (!entry.button.isConnected) buttons.append(entry.button);
        if (!entry.removing && entry.quantity > item.qty) {
          // For compacted stacks, lift a representative top piece even if the
          // number of displayed layers stays the same.
          const firstOutgoing = Math.min(count, entry.pieces.size - 1);
          for (const [index, piece] of entry.pieces) {
            if (index < firstOutgoing) continue;
            gear.attach(piece);
            entry.pieces.delete(index);
            departures.add(piece);
            liftOut(piece);
          }
        }
        entry.quantity = item.qty;
        entry.removing = false;
        entry.top = stackHeight;
        entry.footprint = Math.min(w, depth);
        const label = `${item.name} × ${item.qty} · ${item.totalVolumeL.toFixed(2)} L`;
        entry.button.title = label;
        entry.button.setAttribute('aria-label', label);
        const position = new THREE.Vector3(x, base, z);
        const rotation = turned ? Math.PI / 2 : 0;
        const layoutKey = [x, base, z, rotation].join('/');
        if (layoutKey !== entry.layoutKey) {
          animate(entry.group, position, new THREE.Vector3(1, 1, 1), rotation, 310, settleDelay);
          entry.layoutKey = layoutKey;
        }
        const layer = stackHeight / count;
        for (let index = 0; index < count; index += 1) {
          let piece = entry.pieces.get(index);
          const position = new THREE.Vector3(0, index * layer, 0);
          const scale = new THREE.Vector3(w, layer, depth);
          if (!piece) {
            piece = buildPiece(shape, color);
            piece.position.copy(position);
            if (hasRenderedPack && !removing) {
              piece.position.y += 0.75;
              piece.position.z += 0.22;
              piece.scale.copy(scale).multiplyScalar(0.52);
              piece.rotation.y = -0.30;
            } else {
              piece.scale.copy(scale);
            }
            entry.group.add(piece);
            entry.pieces.set(index, piece);
          }
          const pieceKey = [w, layer, depth, index].join('/');
          if (piece.userData.layoutKey !== pieceKey) {
            piece.userData.layoutKey = pieceKey;
            animate(piece, position, scale, 0, 380, settleDelay);
          }
        }
      }
      objects.forEach((entry, id) => {
        if (next.has(id) || entry.removing) return;
        entry.button.remove();
        entry.removing = true;
        entry.layoutKey = null;
        liftOut(entry.group);
      });
      document.getElementById('suitcaseEmpty').hidden = placements.length > 0;
      host.classList.toggle('is-empty', placements.length === 0);
      hasRenderedPack = true;
      schedule();
    }

    const observer = new ResizeObserver(resize);
    renderer.domElement.addEventListener('webglcontextlost', () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      renderer.dispose();
      renderer.domElement.remove();
      buttons.remove();
      host.classList.remove('has-webgl', 'is-empty');
      onFailure();
    }, { once: true });
    // Compile and render before hiding the existing scene.
    renderer.render(scene, camera);
    host.append(renderer.domElement, buttons);
    host.classList.add('has-webgl');
    observer.observe(host);
    resize();
    return { update, setView(next) { view = { ...next }; schedule(); } };
  };
})();
