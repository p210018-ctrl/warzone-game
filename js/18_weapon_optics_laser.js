(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('18_weapon_optics_laser.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const WEAPON_MODULE_KEYS = Object.freeze({
        M4A1: ['WeaponM4Urgi', 'WeaponM4A1', 'M4A1'],
        MP5: ['WeaponSmgMp5', 'WeaponMp5', 'MP5'],
        MP5SD: ['WeaponSmgMp5', 'WeaponMp5', 'MP5SD', 'MP5'],
        AX50: ['WeaponSniperAx50', 'WeaponAx50', 'AX50'],
        X16: ['WeaponPistolX16', 'WeaponX16', 'X16']
    });

    const OPTICS_PRESETS = Object.freeze({
        M4A1: {
            weaponId: 'M4A1',
            opticName: 'Holo-1x Red Dot',
            reticleType: 'holo',
            hipFovOffset: 0,
            adsFov: 52,
            zoomFactor: 1.44,
            laserEnabled: true,
            laserColor: 0xff2a2a,
            laserMaxRange: 85,
            opticLocalPos: { x: 0.0, y: 0.036, z: -0.14 },
            laserLocalPos: { x: 0.032, y: 0.016, z: -0.34 }
        },
        MP5: {
            weaponId: 'MP5',
            opticName: 'Holo-1x Red Dot',
            reticleType: 'holo',
            hipFovOffset: 2,
            adsFov: 55,
            zoomFactor: 1.38,
            laserEnabled: true,
            laserColor: 0xff2a2a,
            laserMaxRange: 60,
            opticLocalPos: { x: 0.0, y: 0.033, z: -0.12 },
            laserLocalPos: { x: 0.028, y: 0.012, z: -0.28 }
        },
        MP5SD: {
            weaponId: 'MP5SD',
            opticName: 'Holo-1x Red Dot',
            reticleType: 'holo',
            hipFovOffset: 2,
            adsFov: 55,
            zoomFactor: 1.38,
            laserEnabled: true,
            laserColor: 0xff2a2a,
            laserMaxRange: 60,
            opticLocalPos: { x: 0.0, y: 0.033, z: -0.12 },
            laserLocalPos: { x: 0.028, y: 0.012, z: -0.28 }
        },
        AX50: {
            weaponId: 'AX50',
            opticName: 'High-Power Sniper Scope',
            reticleType: 'sniper',
            hipFovOffset: 0,
            adsFov: 20,
            zoomFactor: 3.8,
            laserEnabled: true,
            laserColor: 0xff2a2a,
            laserMaxRange: 140,
            opticLocalPos: { x: 0.0, y: 0.044, z: -0.18 },
            laserLocalPos: { x: 0.036, y: 0.018, z: -0.42 }
        },
        X16: {
            weaponId: 'X16',
            opticName: 'Tritium Iron Sights',
            reticleType: 'iron',
            hipFovOffset: 0,
            adsFov: 60,
            zoomFactor: 1.25,
            laserEnabled: true,
            laserColor: 0xff2a2a,
            laserMaxRange: 45,
            opticLocalPos: { x: 0.0, y: 0.022, z: -0.11 },
            laserLocalPos: { x: 0.018, y: 0.008, z: -0.15 }
        }
    });

    const ATTACHMENTS_CATALOG = Object.freeze({
        none: {
            id: 'none',
            slot: 'any',
            name: '無配件'
        },
        red_dot: {
            id: 'red_dot',
            slot: 'optic',
            name: '紅點瞄準鏡',
            adsFov: 52,
            zoomFactor: 1.45
        },
        sniper_scope: {
            id: 'sniper_scope',
            slot: 'optic',
            name: '狙擊槍倍鏡',
            adsFov: 20,
            zoomFactor: 3.8
        },
        laser_box: {
            id: 'laser_box',
            slot: 'laser',
            name: '激光鐳射盒',
            laserColor: 0xff2a2a,
            laserMaxRange: 85
        }
    });

    function normalizeAttachmentId(rawId) {
        if (!rawId || rawId === 'none' || rawId === 'iron') {
            return null;
        }
        if (rawId === 'reflex_green') {
            return 'red_dot';
        }
        if (rawId === 'peq_red' || rawId === 'peq_green' || rawId === 'laser_green') {
            return 'laser_box';
        }
        return rawId;
    }

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function makeSeededRng(seedInit) {
        let s = (seedInit || 18001) >>> 0;
        return () => {
            s = (s * 1664525 + 1013904223) >>> 0;
            return s / 4294967296;
        };
    }

    function createAnodizedMetalTextures(THREE, disposables, seedVal, baseRgb) {
        if (!THREE || typeof document === 'undefined') {
            return { map: null, roughnessMap: null, bumpMap: null };
        }
        const size = 256;
        const cCanvas = document.createElement('canvas');
        cCanvas.width = size;
        cCanvas.height = size;
        const cCtx = cCanvas.getContext('2d');

        const rCanvas = document.createElement('canvas');
        rCanvas.width = size;
        rCanvas.height = size;
        const rCtx = rCanvas.getContext('2d');

        if (!cCtx || !rCtx) {
            return { map: null, roughnessMap: null, bumpMap: null };
        }

        const rand = makeSeededRng(seedVal);
        const cImg = cCtx.createImageData(size, size);
        const rImg = rCtx.createImageData(size, size);
        const [br, bg, bb] = baseRgb || [42, 45, 50];

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = y * size + x;
                const grain = (rand() - 0.5) * 10;
                const wearWave = Math.sin(x * 0.08 + y * 0.04) * Math.cos(x * 0.03 - y * 0.09);
                const scratch = (rand() > 0.9965) ? 68 : 0;
                const edgeBand = (y < 14 || y > size - 14) && wearWave > 0.35 ? 28 : 0;

                const r = clamp(br + grain + wearWave * 6 + scratch + edgeBand, 14, 175);
                const g = clamp(bg + grain + wearWave * 6 + scratch + edgeBand, 14, 178);
                const b = clamp(bb + grain + wearWave * 6 + scratch + edgeBand, 14, 182);

                const rough = clamp(0.46 - wearWave * 0.08 - (scratch + edgeBand) * 0.0025 + (rand() - 0.5) * 0.06, 0.22, 0.85);
                const rByte = Math.round(rough * 255);

                const o = idx * 4;
                cImg.data[o] = r;
                cImg.data[o + 1] = g;
                cImg.data[o + 2] = b;
                cImg.data[o + 3] = 255;

                rImg.data[o] = rByte;
                rImg.data[o + 1] = rByte;
                rImg.data[o + 2] = rByte;
                rImg.data[o + 3] = 255;
            }
        }

        cCtx.putImageData(cImg, 0, 0);
        rCtx.putImageData(rImg, 0, 0);

        const map = new THREE.CanvasTexture(cCanvas);
        const roughnessMap = new THREE.CanvasTexture(rCanvas);
        if (THREE.SRGBColorSpace) {
            map.colorSpace = THREE.SRGBColorSpace;
        }
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
        disposables.push(map, roughnessMap);
        return { map: map, roughnessMap: roughnessMap };
    }

    function createEtchingLabelTexture(THREE, disposables, textTop, textBottom, seedVal) {
        if (!THREE || typeof document === 'undefined') return null;
        const w = 256;
        const h = 128;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const rand = makeSeededRng(seedVal || 18101);
        ctx.fillStyle = '#26292e';
        ctx.fillRect(0, 0, w, h);

        for (let i = 0; i < 450; i++) {
            const px = rand() * w;
            const py = rand() * h;
            ctx.fillStyle = rand() > 0.5 ? 'rgba(200,210,220,0.08)' : 'rgba(10,10,12,0.16)';
            ctx.fillRect(px, py, 2, 1);
        }

        ctx.strokeStyle = 'rgba(185, 194, 205, 0.55)';
        ctx.lineWidth = 2;
        ctx.strokeRect(10, 12, w - 20, h - 24);

        ctx.fillStyle = 'rgba(215, 224, 234, 0.85)';
        ctx.font = 'bold 20px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(textTop || 'HOLO-X1 1X', w * 0.5, 54);

        ctx.fillStyle = 'rgba(170, 180, 192, 0.72)';
        ctx.font = '15px monospace';
        ctx.fillText(textBottom || 'SN: TW-0842-RD', w * 0.5, 86);

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        disposables.push(tex);
        return tex;
    }

    function createHoloReticleTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.clearRect(0, 0, size, size);
        const cx = size * 0.5;
        const cy = size * 0.5;

        const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 42);
        grad.addColorStop(0, 'rgba(255, 65, 65, 0.95)');
        grad.addColorStop(0.28, 'rgba(255, 42, 42, 0.42)');
        grad.addColorStop(1, 'rgba(255, 30, 30, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, 42, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 52, 52, 0.88)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(cx, cy, 24, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 70, 70, 0.78)';
        ctx.lineWidth = 1.6;
        const ticks = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
        for (let i = 0; i < ticks.length; i++) {
            const a = ticks[i];
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20);
            ctx.lineTo(cx + Math.cos(a) * 27, cy + Math.sin(a) * 27);
            ctx.stroke();
        }

        ctx.fillStyle = '#ff6b6b';
        ctx.beginPath();
        ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
        ctx.fill();

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        disposables.push(tex);
        return tex;
    }

    function createTurretScaleTexture(THREE, disposables, seedVal) {
        if (!THREE || typeof document === 'undefined') return null;
        const w = 256;
        const h = 128;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const rand = makeSeededRng(seedVal || 18202);
        ctx.fillStyle = '#1e2126';
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = '#d8dee6';
        for (let i = 0; i < 32; i++) {
            const x = (i / 32) * w;
            const major = i % 4 === 0;
            ctx.lineWidth = major ? 2.2 : 1.1;
            ctx.beginPath();
            ctx.moveTo(x, h * 0.25);
            ctx.lineTo(x, major ? h * 0.65 : h * 0.48);
            ctx.stroke();

            if (major) {
                ctx.fillStyle = '#e5ebf2';
                ctx.font = 'bold 14px monospace';
                ctx.textAlign = 'center';
                ctx.fillText(String((i / 4) * 2), x, h * 0.88);
            }
        }

        for (let i = 0; i < 180; i++) {
            ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.22)';
            ctx.fillRect(rand() * w, rand() * h, 2, 1);
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        disposables.push(tex);
        return tex;
    }

    function createWarningStickerTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const w = 128;
        const h = 64;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#e6b800';
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = '#141517';
        for (let x = -64; x < w + 64; x += 18) {
            ctx.beginPath();
            ctx.moveTo(x, h);
            ctx.lineTo(x + 9, h);
            ctx.lineTo(x + 21, 0);
            ctx.lineTo(x + 12, 0);
            ctx.closePath();
            ctx.fill();
        }

        ctx.fillStyle = '#e6b800';
        ctx.fillRect(14, 16, w - 28, h - 32);
        ctx.strokeStyle = '#141517';
        ctx.lineWidth = 2;
        ctx.strokeRect(14, 16, w - 28, h - 32);

        ctx.fillStyle = '#141517';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('LASER', w * 0.5, 37);

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        disposables.push(tex);
        return tex;
    }

    function buildRedDotSightGroup(THREE, disposables) {
        const group = new THREE.Group();
        group.name = 'AttachmentRedDotSight';

        const metalTex = createAnodizedMetalTextures(THREE, disposables, 18301, [38, 41, 46]);
        const etchTex = createEtchingLabelTexture(THREE, disposables, 'HOLO-X1 1X', 'SN: TW-0842-RD', 18302);
        const reticleTex = createHoloReticleTexture(THREE, disposables);

        const bodyMat = new THREE.MeshStandardMaterial({
            color: 0x2c3036,
            map: metalTex.map,
            roughnessMap: metalTex.roughnessMap,
            metalness: 0.84,
            roughness: 0.42
        });

        const clampMat = new THREE.MeshStandardMaterial({
            color: 0x383d45,
            map: metalTex.map,
            roughnessMap: metalTex.roughnessMap,
            metalness: 0.88,
            roughness: 0.36
        });

        const etchMat = new THREE.MeshStandardMaterial({
            map: etchTex,
            roughnessMap: metalTex.roughnessMap,
            metalness: 0.78,
            roughness: 0.44
        });

        const lensMat = new THREE.MeshPhysicalMaterial({
            color: 0xff3b3b,
            transparent: true,
            opacity: 0.24,
            roughness: 0.08,
            metalness: 0.15,
            reflectivity: 0.9,
            depthWrite: false,
            side: THREE.DoubleSide
        });

        const reticleMat = new THREE.MeshBasicMaterial({
            map: reticleTex,
            transparent: true,
            opacity: 0.92,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide
        });

        disposables.push(bodyMat, clampMat, etchMat, lensMat, reticleMat);

        const regGeo = (g) => {
            disposables.push(g);
            return g;
        };

        const mountBase = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.036, 0.008, 0.068)), clampMat);
        mountBase.position.set(0, 0.004, 0);
        group.add(mountBase);

        for (let i = -1; i <= 1; i++) {
            const lug = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.038, 0.004, 0.006)), clampMat);
            lug.position.set(0, 0.001, i * 0.02);
            group.add(lug);
        }

        const boltGeo = regGeo(new THREE.CylinderGeometry(0.0032, 0.0032, 0.042, 8));
        boltGeo.rotateZ(Math.PI * 0.5);
        const boltMesh = new THREE.Mesh(boltGeo, clampMat);
        boltMesh.position.set(0, 0.004, -0.014);
        group.add(boltMesh);

        const housingFloor = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.038, 0.007, 0.064)), bodyMat);
        housingFloor.position.set(0, 0.0115, 0);
        group.add(housingFloor);

        const leftWall = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.0045, 0.024, 0.062)), bodyMat);
        leftWall.position.set(-0.0168, 0.025, 0);
        group.add(leftWall);

        const rightWall = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.0045, 0.024, 0.062)), bodyMat);
        rightWall.position.set(0.0168, 0.025, 0);
        group.add(rightWall);

        const hoodArch = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.038, 0.005, 0.056)), bodyMat);
        hoodArch.position.set(0, 0.0375, 0);
        group.add(hoodArch);

        const sidePlate = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.0015, 0.011, 0.036)), etchMat);
        sidePlate.position.set(-0.0195, 0.025, 0.004);
        group.add(sidePlate);

        const rearGlass = new THREE.Mesh(regGeo(new THREE.PlaneGeometry(0.029, 0.021)), lensMat);
        rearGlass.position.set(0, 0.025, 0.024);
        group.add(rearGlass);

        const frontGlass = new THREE.Mesh(regGeo(new THREE.PlaneGeometry(0.029, 0.021)), lensMat);
        frontGlass.position.set(0, 0.025, -0.024);
        group.add(frontGlass);

        const reticlePlane = new THREE.Mesh(regGeo(new THREE.PlaneGeometry(0.024, 0.018)), reticleMat);
        reticlePlane.position.set(0, 0.025, 0.0);
        group.add(reticlePlane);

        return group;
    }

    function buildLaserBoxGroup(THREE, disposables) {
        const group = new THREE.Group();
        group.name = 'AttachmentLaserBox';

        const tanTex = createAnodizedMetalTextures(THREE, disposables, 18401, [148, 124, 86]);
        const darkTex = createAnodizedMetalTextures(THREE, disposables, 18402, [34, 36, 40]);
        const warnTex = createWarningStickerTexture(THREE, disposables);

        const sandPolymerMat = new THREE.MeshStandardMaterial({
            color: 0xb5986a,
            map: tanTex.map,
            roughnessMap: tanTex.roughnessMap,
            metalness: 0.24,
            roughness: 0.62
        });

        const metalTrimMat = new THREE.MeshStandardMaterial({
            color: 0x353940,
            map: darkTex.map,
            roughnessMap: darkTex.roughnessMap,
            metalness: 0.85,
            roughness: 0.38
        });

        const rubberMat = new THREE.MeshStandardMaterial({
            color: 0x1d1f22,
            roughnessMap: darkTex.roughnessMap,
            metalness: 0.08,
            roughness: 0.86
        });

        const warnMat = new THREE.MeshStandardMaterial({
            map: warnTex,
            roughness: 0.5,
            metalness: 0.1
        });

        const emitterRedMat = new THREE.MeshBasicMaterial({
            color: 0xff2a2a
        });

        const emitterIrMat = new THREE.MeshStandardMaterial({
            color: 0x2a1416,
            emissive: 0x660808,
            emissiveIntensity: 0.55,
            roughness: 0.2,
            metalness: 0.7
        });

        disposables.push(sandPolymerMat, metalTrimMat, rubberMat, warnMat, emitterRedMat, emitterIrMat);

        const regGeo = (g) => {
            disposables.push(g);
            return g;
        };

        const mainBody = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.032, 0.026, 0.082)), sandPolymerMat);
        group.add(mainBody);

        const sideRailClamp = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.008, 0.014, 0.044)), metalTrimMat);
        sideRailClamp.position.set(-0.018, -0.004, 0.004);
        group.add(sideRailClamp);

        const dialMesh = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.0085, 0.009, 0.007, 16)), metalTrimMat);
        dialMesh.position.set(0, 0.016, 0.012);
        group.add(dialMesh);

        const fireBtnMesh = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.016, 0.005, 0.018)), rubberMat);
        fireBtnMesh.position.set(0, 0.015, -0.014);
        group.add(fireBtnMesh);

        const warnSticker = new THREE.Mesh(regGeo(new THREE.PlaneGeometry(0.024, 0.012)), warnMat);
        warnSticker.rotation.y = Math.PI * 0.5;
        warnSticker.position.set(0.0164, 0.001, 0.006);
        group.add(warnSticker);

        const redEmitterGeo = regGeo(new THREE.CylinderGeometry(0.0038, 0.0038, 0.012, 12));
        redEmitterGeo.rotateX(Math.PI * 0.5);
        const redEmitter = new THREE.Mesh(redEmitterGeo, emitterRedMat);
        redEmitter.position.set(0.0075, 0.002, -0.044);
        group.add(redEmitter);

        const irEmitterGeo = regGeo(new THREE.CylinderGeometry(0.0042, 0.0042, 0.011, 12));
        irEmitterGeo.rotateX(Math.PI * 0.5);
        const irEmitter = new THREE.Mesh(irEmitterGeo, emitterIrMat);
        irEmitter.position.set(-0.0075, 0.002, -0.043);
        group.add(irEmitter);

        return {
            group: group,
            emitterMat: emitterRedMat
        };
    }

    function buildSniperScopeGroup(THREE, disposables) {
        const group = new THREE.Group();
        group.name = 'AttachmentSniperScope';

        const metalTex = createAnodizedMetalTextures(THREE, disposables, 18501, [34, 37, 42]);
        const turretTex = createTurretScaleTexture(THREE, disposables, 18502);

        const tubeMat = new THREE.MeshStandardMaterial({
            color: 0x26292e,
            map: metalTex.map,
            roughnessMap: metalTex.roughnessMap,
            metalness: 0.86,
            roughness: 0.38
        });

        const ringMat = new THREE.MeshStandardMaterial({
            color: 0x353941,
            map: metalTex.map,
            roughnessMap: metalTex.roughnessMap,
            metalness: 0.88,
            roughness: 0.35
        });

        const turretScaleMat = new THREE.MeshStandardMaterial({
            map: turretTex,
            roughnessMap: metalTex.roughnessMap,
            metalness: 0.82,
            roughness: 0.34
        });

        const emeraldLensMat = new THREE.MeshPhysicalMaterial({
            color: 0x16b878,
            emissive: 0x063d27,
            emissiveIntensity: 0.35,
            transparent: true,
            opacity: 0.72,
            roughness: 0.06,
            metalness: 0.2,
            reflectivity: 0.95
        });

        const honeycombMat = new THREE.MeshStandardMaterial({
            color: 0x15171a,
            metalness: 0.75,
            roughness: 0.52,
            wireframe: true
        });

        disposables.push(tubeMat, ringMat, turretScaleMat, emeraldLensMat, honeycombMat);

        const regGeo = (g) => {
            disposables.push(g);
            return g;
        };

        const tubeGeo = regGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.165, 20));
        tubeGeo.rotateX(Math.PI * 0.5);
        const mainTube = new THREE.Mesh(tubeGeo, tubeMat);
        mainTube.position.set(0, 0.022, 0);
        group.add(mainTube);

        const bellGeo = regGeo(new THREE.CylinderGeometry(0.022, 0.015, 0.042, 20));
        bellGeo.rotateX(Math.PI * 0.5);
        const frontBell = new THREE.Mesh(bellGeo, tubeMat);
        frontBell.position.set(0, 0.022, -0.095);
        group.add(frontBell);

        const shadeGeo = regGeo(new THREE.CylinderGeometry(0.0225, 0.0225, 0.044, 20));
        shadeGeo.rotateX(Math.PI * 0.5);
        const sunshade = new THREE.Mesh(shadeGeo, tubeMat);
        sunshade.position.set(0, 0.022, -0.132);
        group.add(sunshade);

        const honeycombGeo = regGeo(new THREE.CylinderGeometry(0.0205, 0.0205, 0.008, 16));
        honeycombGeo.rotateX(Math.PI * 0.5);
        const honeycomb = new THREE.Mesh(honeycombGeo, honeycombMat);
        honeycomb.position.set(0, 0.022, -0.151);
        group.add(honeycomb);

        const lensGeo = regGeo(new THREE.CircleGeometry(0.0195, 20));
        const frontLens = new THREE.Mesh(lensGeo, emeraldLensMat);
        frontLens.rotation.y = Math.PI;
        frontLens.position.set(0, 0.022, -0.114);
        group.add(frontLens);

        const rearBellGeo = regGeo(new THREE.CylinderGeometry(0.015, 0.019, 0.036, 20));
        rearBellGeo.rotateX(Math.PI * 0.5);
        const rearBell = new THREE.Mesh(rearBellGeo, tubeMat);
        rearBell.position.set(0, 0.022, 0.092);
        group.add(rearBell);

        const elevTurret = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.014, 18)), turretScaleMat);
        elevTurret.position.set(0, 0.042, 0.005);
        group.add(elevTurret);

        const windTurret = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.0105, 0.0105, 0.014, 18)));
        windTurret.geometry.rotateZ(Math.PI * 0.5);
        windTurret.material = turretScaleMat;
        windTurret.position.set(0.021, 0.022, 0.005);
        group.add(windTurret);

        const ringOffsets = [-0.045, 0.045];
        for (let i = 0; i < ringOffsets.length; i++) {
            const zPos = ringOffsets[i];
            const ringBase = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.042, 0.012, 0.02)), ringMat);
            ringBase.position.set(0, 0.005, zPos);
            group.add(ringBase);

            const ringCapGeo = regGeo(new THREE.CylinderGeometry(0.0185, 0.0185, 0.018, 18, 1, true, -Math.PI * 0.5, Math.PI));
            ringCapGeo.rotateZ(-Math.PI * 0.5);
            ringCapGeo.rotateY(Math.PI * 0.5);
            const ringCap = new THREE.Mesh(ringCapGeo, ringMat);
            ringCap.position.set(0, 0.022, zPos);
            group.add(ringCap);

            for (let b = -1; b <= 1; b += 2) {
                const boltGeo = regGeo(new THREE.CylinderGeometry(0.0024, 0.0024, 0.046, 8));
                boltGeo.rotateZ(Math.PI * 0.5);
                const bolt = new THREE.Mesh(boltGeo, ringMat);
                bolt.position.set(0, 0.022 + b * 0.009, zPos);
                group.add(bolt);
            }
        }

        return group;
    }

    function resolveWeaponBodyAnchor(weaponId, fallbackParent) {
        const keys = WEAPON_MODULE_KEYS[weaponId] || [weaponId];
        for (let i = 0; i < keys.length; i = i + 1) {
            const mod = TacticalWarfare[keys[i]];
            if (!mod) continue;
            const candidate = mod.gunGroup
                || mod.weaponGroup
                || mod.modelGroup
                || mod.receiverGroup
                || mod.rootGroup
                || null;
            if (candidate && candidate.isObject3D) {
                return candidate;
            }
        }
        return fallbackParent || null;
    }

    function attachToParent(child, targetParent) {
        if (!child || !targetParent) return;
        if (child.parent !== targetParent) {
            if (child.parent) {
                child.parent.remove(child);
            }
            targetParent.add(child);
        }
    }

    class WeaponOpticsLaser {
        constructor() {
            this.initialized = false;
            this.worldScene = null;
            this.weaponParent = null;
            this.camera = null;
            this.physics = null;
            this.rendererCore = null;

            this.activeWeaponId = 'M4A1';
            this.isAiming = false;
            this.laserActive = true;
            this.baseFov = 75;

            this._weaponLoadouts = {
                M4A1: { optic: null, laser: null },
                MP5: { optic: null, laser: null },
                MP5SD: { optic: null, laser: null },
                AX50: { optic: null, laser: null },
                X16: { optic: null, laser: null }
            };

            this.opticMountGroup = null;
            this.redDotMeshGroup = null;
            this.sniperScopeMeshGroup = null;

            this.peqGroup = null;
            this.laserBoxMeshGroup = null;
            this.peqMat = null;

            this.beamLine = null;
            this.beamGeometry = null;
            this.beamMaterial = null;
            this.spotMesh = null;
            this.spotGeometry = null;
            this.spotMaterial = null;

            this._disposables = [];
            this._rayOrigin = null;
            this._rayDir = null;
            this._unsubscribers = [];
        }

        _syncLoadoutFromGameState(weaponId) {
            if (!GameState || typeof GameState.getWeaponAttachments !== 'function') {
                return;
            }
            const targetWeapon = weaponId || this.activeWeaponId || 'M4A1';
            const stateAtt = GameState.getWeaponAttachments(targetWeapon);
            if (!stateAtt) return;

            this._weaponLoadouts[targetWeapon] = {
                optic: normalizeAttachmentId(stateAtt.optic),
                laser: normalizeAttachmentId(stateAtt.laser)
            };
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('18_weapon_optics_laser.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.rendererCore = opts.rendererCore || TacticalWarfare.RendererCore || null;
            this.worldScene = opts.worldScene || (this.rendererCore && this.rendererCore.getScene()) || null;
            this.weaponParent = opts.weaponParent || (this.rendererCore && this.rendererCore.getWeaponCamera()) || null;
            this.camera = opts.camera || (this.rendererCore && this.rendererCore.getCamera()) || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;

            if (!this.worldScene || !this.weaponParent) {
                throw new Error('18_weapon_optics_laser.js 找不到有效的世界場景或武器相機');
            }

            if (GameState && typeof GameState.get === 'function') {
                const savedFov = GameState.get('settings.baseFov', 75);
                if (typeof savedFov === 'number') this.baseFov = savedFov;
                const savedWeapon = GameState.get('weapon.currentId', null)
                    || GameState.get('weapons.activeId', null)
                    || this.activeWeaponId;
                this.activeWeaponId = savedWeapon;
            }

            this._rayOrigin = new THREE.Vector3();
            this._rayDir = new THREE.Vector3();

            this.clear();
            this._buildOpticsModules();
            this._buildPeqModule();
            this._buildWorldLaserBeamAndSpot();
            this._syncLoadoutFromGameState(this.activeWeaponId);
            this.setWeapon(this.activeWeaponId);

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        _buildOpticsModules() {
            const THREE = global.THREE;

            this.opticMountGroup = new THREE.Group();
            this.opticMountGroup.name = 'WeaponOpticsMountGroup';

            this.redDotMeshGroup = buildRedDotSightGroup(THREE, this._disposables);
            this.sniperScopeMeshGroup = buildSniperScopeGroup(THREE, this._disposables);

            this.opticMountGroup.add(this.redDotMeshGroup);
            this.opticMountGroup.add(this.sniperScopeMeshGroup);
            this.weaponParent.add(this.opticMountGroup);
        }

        _buildPeqModule() {
            const THREE = global.THREE;

            this.peqGroup = new THREE.Group();
            this.peqGroup.name = 'WeaponPeqLaserModule';

            const builtLaser = buildLaserBoxGroup(THREE, this._disposables);
            this.laserBoxMeshGroup = builtLaser.group;
            this.peqMat = builtLaser.emitterMat;

            this.peqGroup.add(this.laserBoxMeshGroup);
            this.weaponParent.add(this.peqGroup);
        }

        _buildWorldLaserBeamAndSpot() {
            const THREE = global.THREE;
            const preset = this.getPreset(this.activeWeaponId);

            const beamPositions = new Float32Array(6);
            this.beamGeometry = new THREE.BufferGeometry();
            this.beamGeometry.setAttribute('position', new THREE.BufferAttribute(beamPositions, 3));

            this.beamMaterial = new THREE.LineBasicMaterial({
                color: preset.laserColor,
                transparent: true,
                opacity: 0.42,
                depthWrite: false
            });

            this.beamLine = new THREE.Line(this.beamGeometry, this.beamMaterial);
            this.beamLine.name = 'TacticalLaserBeam';
            this.beamLine.frustumCulled = false;
            this.beamLine.visible = false;
            this.worldScene.add(this.beamLine);

            this.spotGeometry = new THREE.SphereGeometry(0.045, 10, 10);
            this.spotMaterial = new THREE.MeshBasicMaterial({
                color: preset.laserColor,
                transparent: true,
                opacity: 0.9,
                depthWrite: false
            });

            this.spotMesh = new THREE.Mesh(this.spotGeometry, this.spotMaterial);
            this.spotMesh.name = 'TacticalLaserSpot';
            this.spotMesh.visible = false;
            this.worldScene.add(this.spotMesh);

            this._disposables.push(this.beamGeometry, this.beamMaterial, this.spotGeometry, this.spotMaterial);
        }

        _bindEvents() {
            if (!EventBus || !Events) {
                return;
            }

            if (Events.WEAPON_EQUIP) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_EQUIP, (payload) => {
                        const weaponId = payload && (payload.weaponId || payload.id);
                        if (weaponId) {
                            this.setWeapon(weaponId);
                        }
                    })
                );
            }

            if (Events.GUNSMITH_ATTACHMENT_CHANGE) {
                this._unsubscribers.push(
                    EventBus.on(Events.GUNSMITH_ATTACHMENT_CHANGE, (payload) => {
                        if (!payload) return;
                        const wId = payload.weaponId || this.activeWeaponId;
                        if (payload.slot === 'optic' || payload.slot === 'laser') {
                            this.setSlotAttachment(wId, payload.slot, payload.attachmentId);
                        } else if (payload.attachmentId !== undefined) {
                            this.setAttachment(wId, payload.attachmentId);
                        }
                    })
                );
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(
                    EventBus.on(Events.STATE_CHANGED, (payload) => {
                        if (!payload || typeof payload.path !== 'string') return;
                        if (payload.path === 'gunsmith.optic') {
                            this.setSlotAttachment(payload.weaponId || this.activeWeaponId, 'optic', payload.value);
                        } else if (payload.path === 'gunsmith.laser') {
                            this.setSlotAttachment(payload.weaponId || this.activeWeaponId, 'laser', payload.value);
                        } else if (payload.path === 'weapon.currentId' || payload.path === 'weapons.activeId') {
                            if (payload.value) {
                                this.setWeapon(payload.value);
                            }
                        }
                    })
                );
            }

            if (Events.WEAPON_AIM_CHANGE) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_AIM_CHANGE, (payload) => {
                        if (payload && typeof payload.aiming === 'boolean') {
                            this.setAiming(payload.aiming);
                        }
                    })
                );
            }

            if (Events.SETTINGS_CHANGED) {
                this._unsubscribers.push(
                    EventBus.on(Events.SETTINGS_CHANGED, (payload) => {
                        if (payload && typeof payload.baseFov === 'number') {
                            this.baseFov = payload.baseFov;
                            this._applyTargetFov();
                        }
                    })
                );
            }
        }

        _syncWeaponAttachmentMeshes() {
            const preset = this.getPreset(this.activeWeaponId);
            const loadout = this._weaponLoadouts[preset.weaponId] || {
                optic: null,
                laser: null
            };

            const activeOpticId = normalizeAttachmentId(loadout.optic);
            const activeLaserId = normalizeAttachmentId(loadout.laser);
            const bodyAnchor = resolveWeaponBodyAnchor(preset.weaponId, this.weaponParent);

            attachToParent(this.opticMountGroup, bodyAnchor);
            attachToParent(this.peqGroup, bodyAnchor);

            if (this.opticMountGroup) {
                this.opticMountGroup.position.set(
                    preset.opticLocalPos.x,
                    preset.opticLocalPos.y,
                    preset.opticLocalPos.z
                );
                this.opticMountGroup.visible = Boolean(activeOpticId);
            }

            if (this.redDotMeshGroup) {
                this.redDotMeshGroup.visible = activeOpticId === 'red_dot';
            }

            if (this.sniperScopeMeshGroup) {
                this.sniperScopeMeshGroup.visible = activeOpticId === 'sniper_scope';
            }

            const hasLaserAttachment = activeLaserId === 'laser_box';
            this.laserActive = hasLaserAttachment;

            if (this.peqGroup) {
                this.peqGroup.position.set(
                    preset.laserLocalPos.x,
                    preset.laserLocalPos.y,
                    preset.laserLocalPos.z
                );
                this.peqGroup.visible = hasLaserAttachment;
            }

            if (this.laserBoxMeshGroup) {
                this.laserBoxMeshGroup.visible = hasLaserAttachment;
            }

            if (this.peqMat) {
                this.peqMat.color.setHex(preset.laserColor);
            }
            if (this.beamMaterial) {
                this.beamMaterial.color.setHex(preset.laserColor);
            }
            if (this.spotMaterial) {
                this.spotMaterial.color.setHex(preset.laserColor);
            }

            if (!this.laserActive) {
                if (this.beamLine) this.beamLine.visible = false;
                if (this.spotMesh) this.spotMesh.visible = false;
            }
        }

        setWeapon(weaponId) {
            const preset = OPTICS_PRESETS[weaponId] || OPTICS_PRESETS.M4A1;
            this.activeWeaponId = preset.weaponId;
            this._syncLoadoutFromGameState(preset.weaponId);
            this._syncWeaponAttachmentMeshes();
            this._applyTargetFov();
        }

        setSlotAttachment(weaponId, slotName, attachmentId) {
            if (slotName !== 'optic' && slotName !== 'laser') {
                return false;
            }
            const targetWeapon = (OPTICS_PRESETS[weaponId] || OPTICS_PRESETS[this.activeWeaponId] || OPTICS_PRESETS.M4A1).weaponId;
            if (!this._weaponLoadouts[targetWeapon]) {
                this._weaponLoadouts[targetWeapon] = { optic: null, laser: null };
            }
            this._weaponLoadouts[targetWeapon][slotName] = normalizeAttachmentId(attachmentId);

            if (targetWeapon === this.activeWeaponId) {
                this._syncWeaponAttachmentMeshes();
                this._applyTargetFov();
            }
            return true;
        }

        setAttachment(weaponId, attachmentId) {
            const targetWeapon = (OPTICS_PRESETS[weaponId] || OPTICS_PRESETS[this.activeWeaponId] || OPTICS_PRESETS.M4A1).weaponId;
            if (!this._weaponLoadouts[targetWeapon]) {
                this._weaponLoadouts[targetWeapon] = { optic: null, laser: null };
            }

            const normalized = normalizeAttachmentId(attachmentId);
            if (!normalized) {
                this._weaponLoadouts[targetWeapon].optic = null;
                this._weaponLoadouts[targetWeapon].laser = null;
            } else {
                const item = ATTACHMENTS_CATALOG[normalized];
                if (!item) return false;
                if (item.slot === 'optic') {
                    this._weaponLoadouts[targetWeapon].optic = item.id;
                } else if (item.slot === 'laser') {
                    this._weaponLoadouts[targetWeapon].laser = item.id;
                }
            }

            if (targetWeapon === this.activeWeaponId) {
                this._syncWeaponAttachmentMeshes();
                this._applyTargetFov();
            }
            return true;
        }

        getAttachments(weaponId) {
            const targetWeapon = (OPTICS_PRESETS[weaponId] || OPTICS_PRESETS[this.activeWeaponId] || OPTICS_PRESETS.M4A1).weaponId;
            const current = this._weaponLoadouts[targetWeapon] || { optic: null, laser: null };
            return {
                weaponId: targetWeapon,
                optic: current.optic,
                laser: current.laser
            };
        }

        getPreset(weaponId) {
            const basePreset = OPTICS_PRESETS[weaponId || this.activeWeaponId] || OPTICS_PRESETS.M4A1;
            const loadout = this._weaponLoadouts[basePreset.weaponId];
            if (!loadout) return basePreset;

            let adsFov = basePreset.adsFov;
            let zoomFactor = basePreset.zoomFactor;
            let opticName = basePreset.opticName;

            if (loadout.optic === 'red_dot') {
                adsFov = 52;
                zoomFactor = 1.45;
                opticName = ATTACHMENTS_CATALOG.red_dot.name;
            } else if (loadout.optic === 'sniper_scope') {
                adsFov = 20;
                zoomFactor = 3.8;
                opticName = ATTACHMENTS_CATALOG.sniper_scope.name;
            } else if (!loadout.optic && basePreset.weaponId !== 'X16') {
                adsFov = 60;
                zoomFactor = 1.25;
                opticName = 'Iron Sights';
            }

            return Object.assign({}, basePreset, {
                opticName: opticName,
                adsFov: adsFov,
                zoomFactor: zoomFactor,
                laserEnabled: loadout.laser === 'laser_box'
            });
        }

        setAiming(aiming) {
            this.isAiming = Boolean(aiming);
            this._applyTargetFov();
        }

        setLaserEnabled(enabled) {
            const preset = this.getPreset(this.activeWeaponId);
            const hasLaser = Boolean(this._weaponLoadouts[preset.weaponId] && this._weaponLoadouts[preset.weaponId].laser === 'laser_box');
            this.laserActive = Boolean(enabled) && hasLaser;
            if (this.peqGroup) {
                this.peqGroup.visible = this.laserActive;
            }
            if (!this.laserActive) {
                if (this.beamLine) this.beamLine.visible = false;
                if (this.spotMesh) this.spotMesh.visible = false;
            }
        }

        _applyTargetFov() {
            if (!this.rendererCore || typeof this.rendererCore.setTargetFov !== 'function') {
                return;
            }
            const preset = this.getPreset(this.activeWeaponId);
            if (this.isAiming) {
                this.rendererCore.setTargetFov(preset.adsFov, 15);
            } else {
                const hipFov = clamp(this.baseFov + (preset.hipFovOffset || 0), 55, 110);
                this.rendererCore.setTargetFov(hipFov, 12);
            }
        }

        update(deltaTime, viewOrigin, viewForward) {
            this._syncWeaponAttachmentMeshes();

            if (!this.laserActive || !this.beamLine || !this.spotMesh || !viewOrigin || !viewForward) {
                if (this.beamLine) this.beamLine.visible = false;
                if (this.spotMesh) this.spotMesh.visible = false;
                return;
            }

            const preset = this.getPreset(this.activeWeaponId);
            const maxRange = preset.laserMaxRange || 80;

            this._rayOrigin.set(viewOrigin.x, viewOrigin.y, viewOrigin.z);
            this._rayDir.set(viewForward.x, viewForward.y, viewForward.z);
            if (this._rayDir.lengthSq() < 1e-8) {
                this._rayDir.set(0, 0, -1);
            } else {
                this._rayDir.normalize();
            }

            let endX = this._rayOrigin.x + this._rayDir.x * maxRange;
            let endY = this._rayOrigin.y + this._rayDir.y * maxRange;
            let endZ = this._rayOrigin.z + this._rayDir.z * maxRange;
            let hitNormal = null;
            let hitDist = maxRange;

            if (this.physics && typeof this.physics.raycastCombat === 'function') {
                const hit = this.physics.raycastCombat(this._rayOrigin, this._rayDir, {
                    maxDistance: maxRange,
                    checkEnemies: true,
                    checkExplosives: true,
                    checkWorld: true
                });
                if (hit && hit.point) {
                    endX = hit.point.x;
                    endY = hit.point.y;
                    endZ = hit.point.z;
                    hitNormal = hit.normal || null;
                    hitDist = typeof hit.distance === 'number' ? hit.distance : maxRange;
                }
            }

            const startX = this._rayOrigin.x + 0.14;
            const startY = this._rayOrigin.y - 0.12;
            const startZ = this._rayOrigin.z;

            const posAttr = this.beamGeometry.getAttribute('position');
            posAttr.setXYZ(0, startX, startY, startZ);
            posAttr.setXYZ(1, endX, endY, endZ);
            posAttr.needsUpdate = true;
            this.beamLine.visible = true;

            const offsetN = 0.015;
            const nx = hitNormal ? hitNormal.x : -this._rayDir.x;
            const ny = hitNormal ? hitNormal.y : -this._rayDir.y;
            const nz = hitNormal ? hitNormal.z : -this._rayDir.z;

            this.spotMesh.position.set(endX + nx * offsetN, endY + ny * offsetN, endZ + nz * offsetN);
            const spotScale = clamp(0.65 + hitDist * 0.025, 0.7, 3.2);
            this.spotMesh.scale.set(spotScale, spotScale, spotScale);
            this.spotMesh.visible = true;
        }

        clear() {
            if (this.opticMountGroup && this.opticMountGroup.parent) {
                this.opticMountGroup.parent.remove(this.opticMountGroup);
            }
            if (this.peqGroup && this.peqGroup.parent) {
                this.peqGroup.parent.remove(this.peqGroup);
            }
            if (this.beamLine && this.beamLine.parent) {
                this.beamLine.parent.remove(this.beamLine);
            }
            if (this.spotMesh && this.spotMesh.parent) {
                this.spotMesh.parent.remove(this.spotMesh);
            }

            for (let i = 0; i < this._disposables.length; i++) {
                const item = this._disposables[i];
                if (item && typeof item.dispose === 'function') {
                    item.dispose();
                }
            }
            this._disposables = [];

            this.opticMountGroup = null;
            this.redDotMeshGroup = null;
            this.sniperScopeMeshGroup = null;
            this.laserBoxMeshGroup = null;
            this.peqGroup = null;
            this.peqMat = null;
            this.beamLine = null;
            this.beamGeometry = null;
            this.beamMaterial = null;
            this.spotMesh = null;
            this.spotGeometry = null;
            this.spotMaterial = null;
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clear();
            this.initialized = false;
        }
    }

    const weaponOpticsLaserInstance = new WeaponOpticsLaser();

    const moduleExport = {
        WeaponOpticsLaserClass: WeaponOpticsLaser,
        instance: weaponOpticsLaserInstance,
        OPTICS_PRESETS: OPTICS_PRESETS,
        ATTACHMENTS_CATALOG: ATTACHMENTS_CATALOG
    };

    TacticalWarfare.WeaponOpticsLaser = weaponOpticsLaserInstance;
    TacticalWarfare.registerModule('18_weapon_optics_laser', moduleExport);
})(window);
