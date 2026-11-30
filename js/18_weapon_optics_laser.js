(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare = global.TacticalWarfare || {};
    const EventBus = TacticalWarfare.EventBus || global.EventBus || null;
    const Events = TacticalWarfare.Events || {};
    const GameState = TacticalWarfare.GameState || global.GameState || null;

    const WEAPON_KEYS_BY_ID = Object.freeze({
        M4A1: ['WeaponM4Urgi', 'WeaponM4A1', 'M4A1'],
        MP5: ['WeaponSmgMp5', 'WeaponMp5', 'MP5'],
        AX50: ['WeaponSniperAx50', 'WeaponAx50', 'AX50'],
        X16: ['WeaponPistolX16', 'WeaponX16', 'X16']
    });

    const MOUNT_CONFIGS = Object.freeze({
        M4A1: {
            opticPos: { x: 0.0, y: 0.043, z: -0.052 },
            opticScale: 0.96,
            sightCenterLocal: { x: 0.0, y: 0.025, z: -0.006 },
            adsOffset: { x: 0.0, y: -0.002, z: -0.045 },
            laserPos: { x: 0.032, y: 0.012, z: -0.345 },
            laserScale: 1.0,
            laserRot: { x: 0.0, y: 0.0, z: -Math.PI * 0.5 },
            fovFactor: 0.78
        },
        MP5: {
            opticPos: { x: 0.0, y: 0.037, z: -0.088 },
            opticScale: 0.88,
            sightCenterLocal: { x: 0.0, y: 0.025, z: -0.006 },
            adsOffset: { x: 0.0, y: -0.001, z: -0.040 },
            laserPos: { x: 0.026, y: 0.012, z: -0.265 },
            laserScale: 0.88,
            laserRot: { x: 0.0, y: 0.0, z: -Math.PI * 0.5 },
            fovFactor: 0.80
        },
        AX50: {
            opticPos: { x: 0.0, y: 0.047, z: -0.115 },
            opticScale: 1.0,
            sightCenterLocal: { x: 0.0, y: 0.024, z: 0.012 },
            adsOffset: { x: 0.0, y: 0.0, z: -0.055 },
            laserPos: { x: 0.030, y: 0.012, z: -0.455 },
            laserScale: 0.96,
            laserRot: { x: 0.0, y: 0.0, z: -Math.PI * 0.5 },
            fovFactor: 0.36
        },
        X16: {
            opticPos: { x: 0.0, y: 0.0235, z: -0.072 },
            opticScale: 0.54,
            sightCenterLocal: { x: 0.0, y: 0.025, z: -0.006 },
            adsOffset: { x: 0.0, y: 0.0, z: -0.025 },
            laserPos: { x: 0.0165, y: -0.005, z: -0.118 },
            laserScale: 0.46,
            laserRot: { x: 0.0, y: 0.0, z: -Math.PI * 0.5 },
            fovFactor: 0.84
        }
    });

    const IRON_SIGHT_NAME_PATTERN = /(iron|sight|front.?post|rear.?aperture|diopter|hood|notch|blade)/i;
    const PROTECTED_NAME_PATTERN = /(optic|holo|scope|laser|peq|reticle|glass|rail|receiver|barrel|bolt|stock|grip|mag)/i;

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function resolveWeaponModule(weaponId) {
        const keys = WEAPON_KEYS_BY_ID[weaponId] || [];
        for (let i = 0; i < keys.length; i++) {
            const mod = TacticalWarfare[keys[i]];
            if (mod && (mod.weaponBodyGroup || mod.rootGroup)) {
                return mod;
            }
        }
        return null;
    }

    function createAnodizedMetalMaps(THREE, opts) {
        if (!THREE || typeof document === 'undefined') {
            return { map: null, roughnessMap: null };
        }
        const cfg = opts || {};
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
            return { map: null, roughnessMap: null };
        }

        let seed = (cfg.seed || 5109) >>> 0;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        const base = cfg.baseRgb || [34, 38, 44];
        const amp = typeof cfg.contrastAmp === 'number' ? cfg.contrastAmp : 18;
        const cImg = cCtx.createImageData(size, size);
        const rImg = rCtx.createImageData(size, size);

        for (let y = 0; y < size; y++) {
            const streak = Math.sin(y * 1.45) * 4.5 + (rand() - 0.5) * amp;
            for (let x = 0; x < size; x++) {
                const micro = Math.cos(x * 0.55 + y * 0.31) * 2.5 + (rand() - 0.5) * (amp * 0.65);
                const d = streak + micro;
                const o = (y * size + x) * 4;

                cImg.data[o] = clamp(base[0] + d, 10, 248);
                cImg.data[o + 1] = clamp(base[1] + d, 10, 248);
                cImg.data[o + 2] = clamp(base[2] + d, 10, 248);
                cImg.data[o + 3] = 255;

                const rough = clamp(88 - d * 2.1, 28, 195);
                rImg.data[o] = rough;
                rImg.data[o + 1] = rough;
                rImg.data[o + 2] = rough;
                rImg.data[o + 3] = 255;
            }
        }

        cCtx.putImageData(cImg, 0, 0);
        rCtx.putImageData(rImg, 0, 0);

        if (cfg.label) {
            cCtx.save();
            cCtx.fillStyle = cfg.labelColor || 'rgba(218, 224, 232, 0.55)';
            cCtx.font = 'bold 14px monospace';
            cCtx.fillText(cfg.label, 14, 48);
            if (cfg.subLabel) {
                cCtx.font = '11px monospace';
                cCtx.fillText(cfg.subLabel, 14, 72);
            }
            cCtx.restore();
        }

        const map = new THREE.CanvasTexture(cCanvas);
        const roughnessMap = new THREE.CanvasTexture(rCanvas);
        if (THREE.SRGBColorSpace) {
            map.colorSpace = THREE.SRGBColorSpace;
        }
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
        map.repeat.set(2, 2);
        roughnessMap.repeat.set(2, 2);

        return { map, roughnessMap };
    }

    function createHoloRingTexture(THREE) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.clearRect(0, 0, size, size);
        const cx = size * 0.5;
        const cy = size * 0.5;

        ctx.save();
        ctx.shadowColor = 'rgba(255, 36, 36, 0.95)';
        ctx.shadowBlur = 14;
        ctx.strokeStyle = 'rgba(255, 48, 48, 0.96)';
        ctx.lineWidth = 6.5;

        const segments = 4;
        const gapAngle = 0.14;
        const span = (Math.PI * 2 - gapAngle * segments) / segments;
        const radius = size * 0.31;

        for (let i = 0; i < segments; i++) {
            const start = i * (span + gapAngle) - Math.PI * 0.5 + gapAngle * 0.5;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, start, start + span);
            ctx.stroke();
        }

        ctx.fillStyle = 'rgba(255, 64, 64, 1.0)';
        ctx.beginPath();
        ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        return tex;
    }

    function createLaserFlareTexture(THREE) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const cx = size * 0.5;
        const cy = size * 0.5;
        const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, size * 0.5);
        grad.addColorStop(0.0, 'rgba(255, 235, 235, 1.0)');
        grad.addColorStop(0.22, 'rgba(255, 42, 42, 0.95)');
        grad.addColorStop(0.55, 'rgba(220, 12, 12, 0.38)');
        grad.addColorStop(1.0, 'rgba(180, 0, 0, 0.0)');

        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        return tex;
    }

    class WeaponOpticsLaser {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.weaponParent = null;
            this.camera = null;
            this.physics = null;

            this.activeWeaponId = 'M4A1';
            this.opticId = 'none';
            this.laserId = 'none';
            this.isAiming = false;
            this._wasAiming = false;

            this._opticGroup = null;
            this._holoAssembly = null;
            this._sniperScopeAssembly = null;
            this._holoReticleMesh = null;
            this._sightCenterAnchor = null;

            this._laserGroup = null;
            this._laserBeam = null;
            this._laserCoreBeam = null;
            this._laserBeamMat = null;
            this._laserCoreMat = null;
            this._laserDotGroup = null;
            this._laserDotCore = null;
            this._laserDotFlareSprite = null;
            this._laserDotFlareMat = null;
            this._laserDotLight = null;

            this._hiddenIronSights = [];
            this._restRootPos = null;
            this._restRootTargetId = null;

            this._geometries = [];
            this._materials = [];
            this._textures = [];
            this._unsubscribers = [];

            this._scopeOverlayEl = null;
            this._baseFov = null;
            this._tmpOrigin = null;
            this._tmpDir = null;
            this._tmpHit = null;
            this._tmpNormal = null;
            this._tmpQuat = null;
            this._tmpUp = null;
        }

        _trackGeo(geo) {
            if (geo) this._geometries.push(geo);
            return geo;
        }

        _trackMat(mat) {
            if (mat) this._materials.push(mat);
            return mat;
        }

        _trackTex(tex) {
            if (tex) this._textures.push(tex);
            return tex;
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) return this;

            const opts = options || {};
            const rc = opts.rendererCore || TacticalWarfare.RendererCore || null;
            this.scene = opts.worldScene || opts.scene || (rc && typeof rc.getScene === 'function' ? rc.getScene() : null);
            this.camera = opts.camera || (rc && typeof rc.getCamera === 'function' ? rc.getCamera() : null);
            this.weaponParent = opts.weaponParent || (rc && typeof rc.getWeaponCamera === 'function' ? rc.getWeaponCamera() : this.camera);
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;

            if (this.camera && typeof this.camera.fov === 'number' && this._baseFov === null) {
                this._baseFov = this.camera.fov;
            }

            this._restRootPos = new THREE.Vector3();
            this._tmpOrigin = new THREE.Vector3();
            this._tmpDir = new THREE.Vector3();
            this._tmpHit = new THREE.Vector3();
            this._tmpNormal = new THREE.Vector3(0, 1, 0);
            this._tmpQuat = new THREE.Quaternion();
            this._tmpUp = new THREE.Vector3(0, 0, -1);

            this.clear();
            this._buildOpticAssemblies(THREE);
            this._buildPeq15AndDotAssemblies(THREE);
            this._ensureSniperScopeReticleOverlay();
            this._syncAttachmentsFromState();
            this._reparentToActiveWeapon();

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        _restoreHiddenIronSights() {
            for (let i = 0; i < this._hiddenIronSights.length; i++) {
                const entry = this._hiddenIronSights[i];
                if (entry && entry.obj) {
                    entry.obj.visible = entry.prevVisible;
                }
            }
            this._hiddenIronSights = [];
        }

        _syncIronSightsVisibility(wMod, hideForOptic) {
            if (!hideForOptic) {
                this._restoreHiddenIronSights();
                return;
            }

            const roots = [];
            if (wMod) {
                if (wMod.weaponBodyGroup && roots.indexOf(wMod.weaponBodyGroup) === -1) {
                    roots.push(wMod.weaponBodyGroup);
                }
                if (wMod.rootGroup && roots.indexOf(wMod.rootGroup) === -1) {
                    roots.push(wMod.rootGroup);
                }
            }

            const alreadyTracked = new Set(this._hiddenIronSights.map((x) => x.obj));

            for (let r = 0; r < roots.length; r++) {
                roots[r].traverse((child) => {
                    if (!child || !child.name) return;
                    if (child === this._opticGroup || child === this._laserGroup) return;
                    if (
                        (this._opticGroup && this._opticGroup.children.indexOf(child) !== -1) ||
                        (this._laserGroup && this._laserGroup.children.indexOf(child) !== -1)
                    ) {
                        return;
                    }
                    if (PROTECTED_NAME_PATTERN.test(child.name)) return;
                    if (!IRON_SIGHT_NAME_PATTERN.test(child.name)) return;
                    if (alreadyTracked.has(child)) return;

                    this._hiddenIronSights.push({
                        obj: child,
                        prevVisible: child.visible
                    });
                    alreadyTracked.add(child);
                    child.visible = false;
                });
            }
        }

        _buildOpticAssemblies(THREE) {
            const blackMaps = createAnodizedMetalMaps(THREE, {
                seed: 8801,
                baseRgb: [32, 36, 42],
                contrastAmp: 18,
                label: 'HWS EXPS3-0 // L3HARRIS',
                subLabel: '65 MOA RING + 1 MOA DOT'
            });
            const fdeMaps = createAnodizedMetalMaps(THREE, {
                seed: 8802,
                baseRgb: [162, 128, 78],
                contrastAmp: 16,
                label: '5-25x56 FFP MIL-R',
                subLabel: '0.1 MIL CW // ZERO STOP'
            });
            const steelMaps = createAnodizedMetalMaps(THREE, {
                seed: 8803,
                baseRgb: [176, 184, 196],
                contrastAmp: 12
            });

            this._trackTex(blackMaps.map);
            this._trackTex(blackMaps.roughnessMap);
            this._trackTex(fdeMaps.map);
            this._trackTex(fdeMaps.roughnessMap);
            this._trackTex(steelMaps.map);
            this._trackTex(steelMaps.roughnessMap);

            const hoodMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: blackMaps.map,
                roughnessMap: blackMaps.roughnessMap,
                roughness: 0.28,
                metalness: 0.92,
                envMapIntensity: 1.6
            }));

            const scopeTubeMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: fdeMaps.map,
                roughnessMap: fdeMaps.roughnessMap,
                roughness: 0.26,
                metalness: 0.89,
                envMapIntensity: 1.55
            }));

            const hardwareMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: steelMaps.map,
                roughnessMap: steelMaps.roughnessMap,
                roughness: 0.22,
                metalness: 0.95,
                envMapIntensity: 1.7
            }));

            const cavityMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0x0b0e12,
                roughness: 0.42,
                metalness: 0.85
            }));

            const holoGlassMat = this._trackMat(new THREE.MeshPhysicalMaterial({
                color: 0xd9f2ff,
                transparent: true,
                opacity: 0.12,
                roughness: 0.04,
                metalness: 0.08,
                ior: 1.52,
                reflectivity: 0.6,
                depthWrite: false,
                side: THREE.DoubleSide
            }));

            const scopeLensMat = this._trackMat(new THREE.MeshPhysicalMaterial({
                color: 0x2c6e58,
                emissive: 0x081a14,
                transparent: true,
                opacity: 0.22,
                roughness: 0.05,
                metalness: 0.12,
                depthWrite: false,
                side: THREE.DoubleSide
            }));

            const holoRingTex = this._trackTex(createHoloRingTexture(THREE));
            const holoReticleMat = this._trackMat(new THREE.MeshBasicMaterial({
                map: holoRingTex,
                color: 0xff3636,
                transparent: true,
                opacity: 0.96,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide
            }));

            const opticGroup = new THREE.Group();
            opticGroup.name = 'WeaponOpticPrecisionGroup';
            opticGroup.visible = false;

            const qdMountBase = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.032, 0.007, 0.072)),
                hoodMat
            );
            qdMountBase.position.set(0, 0.0035, 0);
            opticGroup.add(qdMountBase);

            for (const lx of [-0.017, 0.017]) {
                const qdLever = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.004, 0.006, 0.026)),
                    hardwareMat
                );
                qdLever.position.set(lx, 0.005, 0.004);
                opticGroup.add(qdLever);
            }

            const holoAssembly = new THREE.Group();
            holoAssembly.name = 'HoloExps3Assembly';

            const lowerChassis = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.036, 0.010, 0.078)),
                hoodMat
            );
            lowerChassis.position.set(0, 0.011, 0);
            holoAssembly.add(lowerChassis);

            const hoodTop = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.038, 0.006, 0.064)),
                hoodMat
            );
            hoodTop.position.set(0, 0.040, -0.004);
            holoAssembly.add(hoodTop);

            for (const side of [-1, 1]) {
                const sideWall = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.0045, 0.026, 0.064)),
                    hoodMat
                );
                sideWall.position.set(side * 0.0168, 0.025, -0.004);
                holoAssembly.add(sideWall);

                const frontStrut = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.0045, 0.024, 0.008)),
                    hoodMat
                );
                frontStrut.position.set(side * 0.0165, 0.024, -0.032);
                frontStrut.rotation.x = -0.22;
                holoAssembly.add(frontStrut);
            }

            const rearHoodBlock = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.036, 0.018, 0.014)),
                hoodMat
            );
            rearHoodBlock.position.set(0, 0.023, 0.030);
            holoAssembly.add(rearHoodBlock);

            const buttonDefs = [
                { x: -0.010, z: 0.028, name: 'HoloBtnDown' },
                { x: 0.010, z: 0.028, name: 'HoloBtnUp' },
                { x: 0.0, z: 0.034, name: 'HoloBtnNv' }
            ];
            for (let b = 0; b < buttonDefs.length; b++) {
                const bd = buttonDefs[b];
                const btn = new THREE.Mesh(
                    this._trackGeo(new THREE.CylinderGeometry(0.0042, 0.0046, 0.004, 14)).rotateX(Math.PI / 2),
                    hardwareMat
                );
                btn.name = bd.name;
                btn.position.set(bd.x, 0.023, bd.z);
                holoAssembly.add(btn);
            }

            const windageTurret = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0052, 0.0052, 0.006, 14)).rotateZ(Math.PI / 2),
                hardwareMat
            );
            windageTurret.position.set(0.021, 0.022, -0.008);
            holoAssembly.add(windageTurret);

            const elevationTurret = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0052, 0.0052, 0.006, 14)),
                hardwareMat
            );
            elevationTurret.position.set(0.012, 0.043, -0.014);
            holoAssembly.add(elevationTurret);

            const holoGlass = new THREE.Mesh(
                this._trackGeo(new THREE.PlaneGeometry(0.027, 0.021)),
                holoGlassMat
            );
            holoGlass.name = 'HoloHighTransmittanceGlass';
            holoGlass.position.set(0, 0.025, -0.006);
            holoGlass.renderOrder = 10;
            holoAssembly.add(holoGlass);

            const holoReticle = new THREE.Mesh(
                this._trackGeo(new THREE.PlaneGeometry(0.016, 0.016)),
                holoReticleMat
            );
            holoReticle.name = 'HoloFloatingRedRingReticle';
            holoReticle.position.set(0, 0.025, -0.006);
            holoReticle.renderOrder = 12;
            holoAssembly.add(holoReticle);
            this._holoReticleMesh = holoReticle;

            opticGroup.add(holoAssembly);
            this._holoAssembly = holoAssembly;

            const sniperAssembly = new THREE.Group();
            sniperAssembly.name = 'SniperScope5_25Assembly';
            sniperAssembly.visible = false;

            for (const rz of [-0.044, 0.036]) {
                const ringLower = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.030, 0.012, 0.018)),
                    hoodMat
                );
                ringLower.position.set(0, 0.012, rz);
                sniperAssembly.add(ringLower);

                const ringUpper = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.030, 0.010, 0.018)),
                    hoodMat
                );
                ringUpper.position.set(0, 0.035, rz);
                sniperAssembly.add(ringUpper);

                for (const sx of [-0.0165, 0.0165]) {
                    const bolt = new THREE.Mesh(
                        this._trackGeo(new THREE.CylinderGeometry(0.0022, 0.0022, 0.004, 10)).rotateZ(Math.PI / 2),
                        hardwareMat
                    );
                    bolt.position.set(sx, 0.023, rz);
                    sniperAssembly.add(bolt);
                }
            }

            const mainTube = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.135, 20)).rotateX(Math.PI / 2),
                scopeTubeMat
            );
            mainTube.position.set(0, 0.024, -0.006);
            sniperAssembly.add(mainTube);

            const ocularBell = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0165, 0.0142, 0.046, 20)).rotateX(Math.PI / 2),
                scopeTubeMat
            );
            ocularBell.position.set(0, 0.024, 0.078);
            sniperAssembly.add(ocularBell);

            const magRing = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0175, 0.0175, 0.011, 20)).rotateX(Math.PI / 2),
                hoodMat
            );
            magRing.position.set(0, 0.024, 0.062);
            sniperAssembly.add(magRing);

            const magThrowLever = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.004, 0.005, 0.018)),
                hardwareMat
            );
            magThrowLever.position.set(-0.019, 0.027, 0.062);
            magThrowLever.rotation.z = 0.35;
            sniperAssembly.add(magThrowLever);

            const objectiveBell = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0235, 0.0145, 0.068, 22)).rotateX(Math.PI / 2),
                scopeTubeMat
            );
            objectiveBell.position.set(0, 0.024, -0.105);
            sniperAssembly.add(objectiveBell);

            const sunshade = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.044, 22)).rotateX(Math.PI / 2),
                hoodMat
            );
            sunshade.position.set(0, 0.024, -0.158);
            sniperAssembly.add(sunshade);

            const objBore = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0205, 0.0205, 0.006, 20)).rotateX(Math.PI / 2),
                cavityMat
            );
            objBore.position.set(0, 0.024, -0.180);
            sniperAssembly.add(objBore);

            const objGlass = new THREE.Mesh(
                this._trackGeo(new THREE.CircleGeometry(0.020, 20)),
                scopeLensMat
            );
            objGlass.position.set(0, 0.024, -0.177);
            sniperAssembly.add(objGlass);

            const elevTower = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0115, 0.0115, 0.016, 18)),
                hoodMat
            );
            elevTower.position.set(0, 0.044, -0.008);
            sniperAssembly.add(elevTower);

            const elevCap = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0122, 0.0122, 0.005, 18)),
                hardwareMat
            );
            elevCap.position.set(0, 0.053, -0.008);
            sniperAssembly.add(elevCap);

            const windTower = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.015, 18)).rotateZ(Math.PI / 2),
                hoodMat
            );
            windTower.position.set(0.021, 0.024, -0.008);
            sniperAssembly.add(windTower);

            const parallaxKnob = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0105, 0.0105, 0.014, 18)).rotateZ(Math.PI / 2),
                hoodMat
            );
            parallaxKnob.position.set(-0.021, 0.024, -0.088);
            sniperAssembly.add(parallaxKnob);

            opticGroup.add(sniperAssembly);
            this._sniperScopeAssembly = sniperAssembly;

            const sightCenterAnchor = new THREE.Object3D();
            sightCenterAnchor.name = 'OpticOpticalAxisCenterAnchor';
            sightCenterAnchor.position.set(0, 0.025, -0.006);
            opticGroup.add(sightCenterAnchor);
            this._sightCenterAnchor = sightCenterAnchor;

            this._opticGroup = opticGroup;
        }

        _buildPeq15AndDotAssemblies(THREE) {
            const peqMaps = createAnodizedMetalMaps(THREE, {
                seed: 9901,
                baseRgb: [152, 118, 70],
                contrastAmp: 17,
                label: 'AN/PEQ-15 ATPIAL',
                subLabel: 'IR/VIS LASER + ILLUM'
            });
            const darkMaps = createAnodizedMetalMaps(THREE, {
                seed: 9902,
                baseRgb: [28, 32, 38],
                contrastAmp: 14
            });

            this._trackTex(peqMaps.map);
            this._trackTex(peqMaps.roughnessMap);
            this._trackTex(darkMaps.map);
            this._trackTex(darkMaps.roughnessMap);

            const peqBodyMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: peqMaps.map,
                roughnessMap: peqMaps.roughnessMap,
                roughness: 0.30,
                metalness: 0.86,
                envMapIntensity: 1.5
            }));

            const clampMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: darkMaps.map,
                roughnessMap: darkMaps.roughnessMap,
                roughness: 0.25,
                metalness: 0.94,
                envMapIntensity: 1.65
            }));

            const boreMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0x090b0e,
                roughness: 0.45,
                metalness: 0.8
            }));

            const redEmitterMat = this._trackMat(new THREE.MeshBasicMaterial({
                color: 0xff2222
            }));

            const irLensMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0x2a0912,
                emissive: 0x160308,
                roughness: 0.14,
                metalness: 0.35
            }));

            this._laserBeamMat = this._trackMat(new THREE.MeshBasicMaterial({
                color: 0xff1a1a,
                transparent: true,
                opacity: 0.36,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide
            }));

            this._laserCoreMat = this._trackMat(new THREE.MeshBasicMaterial({
                color: 0xff6b6b,
                transparent: true,
                opacity: 0.72,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide
            }));

            const laserGroup = new THREE.Group();
            laserGroup.name = 'Peq15RightSideLaserGroup';
            laserGroup.visible = false;

            const railClamp = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.036, 0.008, 0.068)),
                clampMat
            );
            railClamp.position.set(0, 0.004, 0);
            laserGroup.add(railClamp);

            const thumbScrew = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0055, 0.0055, 0.012, 12)).rotateZ(Math.PI / 2),
                clampMat
            );
            thumbScrew.position.set(0.022, 0.005, -0.008);
            laserGroup.add(thumbScrew);

            const bodyMain = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.044, 0.022, 0.088)),
                peqBodyMat
            );
            bodyMain.position.set(0, 0.018, 0.002);
            laserGroup.add(bodyMain);

            const frontBezel = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.046, 0.024, 0.010)),
                clampMat
            );
            frontBezel.position.set(0, 0.018, -0.044);
            laserGroup.add(frontBezel);

            const fireButton = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.026, 0.005, 0.028)),
                clampMat
            );
            fireButton.position.set(0, 0.031, 0.016);
            laserGroup.add(fireButton);

            const modeDial = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0075, 0.0075, 0.006, 16)),
                clampMat
            );
            modeDial.position.set(0, 0.031, -0.014);
            laserGroup.add(modeDial);

            const dialTab = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.003, 0.003, 0.014)),
                peqBodyMat
            );
            dialTab.position.set(0, 0.034, -0.014);
            dialTab.rotation.y = 0.45;
            laserGroup.add(dialTab);

            for (const bx of [-0.012, 0.012]) {
                const bore = new THREE.Mesh(
                    this._trackGeo(new THREE.CylinderGeometry(0.0046, 0.0046, 0.006, 14)).rotateX(Math.PI / 2),
                    boreMat
                );
                bore.position.set(bx, 0.018, -0.049);
                laserGroup.add(bore);
            }

            const visLaserAperture = new THREE.Mesh(
                this._trackGeo(new THREE.CircleGeometry(0.0028, 12)),
                redEmitterMat
            );
            visLaserAperture.position.set(-0.012, 0.018, -0.0522);
            laserGroup.add(visLaserAperture);

            const irLaserAperture = new THREE.Mesh(
                this._trackGeo(new THREE.CircleGeometry(0.0032, 12)),
                irLensMat
            );
            irLaserAperture.position.set(0.012, 0.018, -0.0522);
            laserGroup.add(irLaserAperture);

            const irIlluminator = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0068, 0.0068, 0.008, 16)).rotateX(Math.PI / 2),
                irLensMat
            );
            irIlluminator.position.set(0, 0.018, -0.049);
            laserGroup.add(irIlluminator);

            const outerBeamGeo = this._trackGeo(new THREE.CylinderGeometry(0.0014, 0.0014, 1, 8)).rotateX(Math.PI / 2);
            outerBeamGeo.translate(0, 0, -0.5);
            const outerBeam = new THREE.Mesh(outerBeamGeo, this._laserBeamMat);
            outerBeam.name = 'Peq15FineRedLaserBeam';
            outerBeam.position.set(-0.012, 0.018, -0.053);
            outerBeam.frustumCulled = false;
            outerBeam.renderOrder = 15;
            laserGroup.add(outerBeam);

            const innerCoreGeo = this._trackGeo(new THREE.CylinderGeometry(0.00055, 0.00055, 1, 6)).rotateX(Math.PI / 2);
            innerCoreGeo.translate(0, 0, -0.5);
            const innerCoreBeam = new THREE.Mesh(innerCoreGeo, this._laserCoreMat);
            innerCoreBeam.name = 'Peq15FineRedLaserCore';
            innerCoreBeam.position.set(-0.012, 0.018, -0.053);
            innerCoreBeam.frustumCulled = false;
            innerCoreBeam.renderOrder = 16;
            laserGroup.add(innerCoreBeam);

            this._laserGroup = laserGroup;
            this._laserBeam = outerBeam;
            this._laserCoreBeam = innerCoreBeam;

            const dotGroup = new THREE.Group();
            dotGroup.name = 'Peq15ImpactRedDotGroup';
            dotGroup.visible = false;

            const dotCoreMat = this._trackMat(new THREE.MeshBasicMaterial({
                color: 0xffffff,
                transparent: true,
                opacity: 0.98,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            }));
            const dotCore = new THREE.Mesh(
                this._trackGeo(new THREE.SphereGeometry(0.0065, 12, 12)),
                dotCoreMat
            );
            dotCore.renderOrder = 20;
            dotGroup.add(dotCore);

            const flareTex = this._trackTex(createLaserFlareTexture(THREE));
            const flareMat = this._trackMat(new THREE.SpriteMaterial({
                map: flareTex,
                color: 0xff2828,
                transparent: true,
                opacity: 0.92,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            }));
            const flareSprite = new THREE.Sprite(flareMat);
            flareSprite.scale.set(0.065, 0.065, 1);
            flareSprite.renderOrder = 21;
            dotGroup.add(flareSprite);

            if (typeof THREE.PointLight === 'function') {
                const dotLight = new THREE.PointLight(0xff2424, 1.35, 1.4, 2.0);
                dotLight.position.set(0, 0.015, 0);
                dotGroup.add(dotLight);
                this._laserDotLight = dotLight;
            }

            this._laserDotGroup = dotGroup;
            this._laserDotCore = dotCore;
            this._laserDotFlareSprite = flareSprite;
            this._laserDotFlareMat = flareMat;
        }

        _ensureSniperScopeReticleOverlay() {
            if (typeof global.document === 'undefined') return;
            if (this._scopeOverlayEl) return;

            const doc = global.document;
            const el = doc.createElement('div');
            el.id = 'tw-sniper-mil-reticle-overlay';
            el.style.cssText = [
                'position:fixed',
                'inset:0',
                'pointer-events:none',
                'z-index:38',
                'display:none',
                'align-items:center',
                'justify-content:center',
                'background:radial-gradient(circle at center, rgba(0,0,0,0) 28%, rgba(0,0,0,0.82) 45%, rgba(0,0,0,0.98) 63%)'
            ].join(';');

            const milTicks = [-4, -3, -2, -1, 1, 2, 3, 4];
            let svgMarks = '';
            for (let i = 0; i < milTicks.length; i++) {
                const m = milTicks[i];
                const offset = m * 24;
                const major = Math.abs(m) === 2 || Math.abs(m) === 4;
                const hLen = major ? 7 : 4;
                svgMarks += '<line x1="' + (200 + offset) + '" y1="' + (200 - hLen) + '" x2="' + (200 + offset) + '" y2="' + (200 + hLen) + '" stroke="rgba(225,232,240,0.88)" stroke-width="1.2"/>';
                svgMarks += '<line x1="' + (200 - hLen) + '" y1="' + (200 + offset) + '" x2="' + (200 + hLen) + '" y2="' + (200 + offset) + '" stroke="rgba(225,232,240,0.88)" stroke-width="1.2"/>';
            }

            el.innerHTML = [
                '<div style="position:relative;width:54vmin;height:54vmin;border-radius:50%;border:2px solid rgba(255,255,255,0.28);box-shadow:0 0 0 9999px rgba(0,0,0,0.75);overflow:hidden;">',
                '<svg viewBox="0 0 400 400" style="width:100%;height:100%;">',
                '<line x1="0" y1="200" x2="88" y2="200" stroke="rgba(18,22,28,0.95)" stroke-width="3.2"/>',
                '<line x1="312" y1="200" x2="400" y2="200" stroke="rgba(18,22,28,0.95)" stroke-width="3.2"/>',
                '<line x1="200" y1="0" x2="200" y2="88" stroke="rgba(18,22,28,0.95)" stroke-width="3.2"/>',
                '<line x1="200" y1="312" x2="200" y2="400" stroke="rgba(18,22,28,0.95)" stroke-width="3.2"/>',
                '<line x1="88" y1="200" x2="312" y2="200" stroke="rgba(225,232,240,0.78)" stroke-width="1.1"/>',
                '<line x1="200" y1="88" x2="200" y2="312" stroke="rgba(225,232,240,0.78)" stroke-width="1.1"/>',
                svgMarks,
                '<circle cx="200" cy="200" r="22" fill="none" stroke="rgba(255,52,52,0.55)" stroke-width="1"/>',
                '<circle cx="200" cy="200" r="2.3" fill="#ff2e2e"/>',
                '</svg>',
                '</div>'
            ].join('');

            doc.body.appendChild(el);
            this._scopeOverlayEl = el;
        }

        _syncAttachmentsFromState() {
            if (!GameState || typeof GameState.get !== 'function') return;
            const att = typeof GameState.getWeaponAttachments === 'function'
                ? GameState.getWeaponAttachments(this.activeWeaponId)
                : null;
            const nextOptic = (att && att.optic) || GameState.get('gunsmith.optic', this.opticId) || 'none';
            const nextLaser = (att && att.laser) || GameState.get('gunsmith.laser', this.laserId) || 'none';
            this.opticId = String(nextOptic);
            this.laserId = String(nextLaser);
        }

        _isSniperScopeEquipped() {
            const o = String(this.opticId || '').toLowerCase();
            return o.indexOf('sniper') !== -1 || o.indexOf('scope') !== -1 || o.indexOf('8x') !== -1 || o.indexOf('6x') !== -1 || o.indexOf('5-25') !== -1;
        }

        _reparentToActiveWeapon() {
            if (!this._opticGroup || !this._laserGroup) return;

            const phase = GameState && typeof GameState.get === 'function'
                ? String(GameState.get('phase', 'lobby')).toLowerCase()
                : 'lobby';
            const inCombat = phase === 'combat';

            const wMod = resolveWeaponModule(this.activeWeaponId);
            const mountTarget = (wMod && (wMod.weaponBodyGroup || wMod.rootGroup)) || null;
            const cfg = MOUNT_CONFIGS[this.activeWeaponId] || MOUNT_CONFIGS.M4A1;

            const hasOptic = Boolean(inCombat && mountTarget && this.opticId && this.opticId !== 'none');
            const hasLaser = Boolean(inCombat && mountTarget && this.laserId && this.laserId !== 'none');

            this._opticGroup.visible = hasOptic;
            this._laserGroup.visible = hasLaser;

            if (mountTarget) {
                if (this._opticGroup.parent !== mountTarget) {
                    if (this._opticGroup.parent) this._opticGroup.parent.remove(this._opticGroup);
                    mountTarget.add(this._opticGroup);
                }
                if (this._laserGroup.parent !== mountTarget) {
                    if (this._laserGroup.parent) this._laserGroup.parent.remove(this._laserGroup);
                    mountTarget.add(this._laserGroup);
                }

                this._opticGroup.position.set(cfg.opticPos.x, cfg.opticPos.y, cfg.opticPos.z);
                this._opticGroup.scale.setScalar(cfg.opticScale);

                const isSniper = this.activeWeaponId === 'AX50' && this._isSniperScopeEquipped();
                if (this._holoAssembly) this._holoAssembly.visible = !isSniper;
                if (this._sniperScopeAssembly) this._sniperScopeAssembly.visible = isSniper;

                if (this._sightCenterAnchor) {
                    if (isSniper) {
                        this._sightCenterAnchor.position.set(0, 0.024, 0.012);
                    } else {
                        this._sightCenterAnchor.position.set(
                            cfg.sightCenterLocal.x,
                            cfg.sightCenterLocal.y,
                            cfg.sightCenterLocal.z
                        );
                    }
                }

                this._syncIronSightsVisibility(wMod, hasOptic);

                this._laserGroup.position.set(cfg.laserPos.x, cfg.laserPos.y, cfg.laserPos.z);
                this._laserGroup.rotation.set(cfg.laserRot.x, cfg.laserRot.y, cfg.laserRot.z);
                this._laserGroup.scale.setScalar(cfg.laserScale);
            } else {
                this._restoreHiddenIronSights();
                if (this._opticGroup.parent) this._opticGroup.parent.remove(this._opticGroup);
                if (this._laserGroup.parent) this._laserGroup.parent.remove(this._laserGroup);
                this._opticGroup.visible = false;
                this._laserGroup.visible = false;
            }

            if (this._laserDotGroup) {
                const worldParent = this.scene || null;
                if (hasLaser && worldParent) {
                    if (this._laserDotGroup.parent !== worldParent) {
                        if (this._laserDotGroup.parent) this._laserDotGroup.parent.remove(this._laserDotGroup);
                        worldParent.add(this._laserDotGroup);
                    }
                } else {
                    this._laserDotGroup.visible = false;
                }
            }
        }

        _alignAdsToOpticalCenter(dt) {
            const wMod = resolveWeaponModule(this.activeWeaponId);
            if (!wMod || !wMod.rootGroup || !this._opticGroup || !this._opticGroup.visible || !this._sightCenterAnchor) {
                this._wasAiming = this.isAiming;
                return;
            }

            const targetId = this.activeWeaponId + ':' + (wMod.rootGroup.uuid || '');
            if (this._restRootTargetId !== targetId && this._restRootPos) {
                this._restRootPos.copy(wMod.rootGroup.position);
                this._restRootTargetId = targetId;
            }

            if (!this.isAiming && this._wasAiming && this._restRootPos) {
                const releaseAlpha = clamp(1 - Math.exp(-22 * dt), 0, 1);
                wMod.rootGroup.position.x = lerp(wMod.rootGroup.position.x, this._restRootPos.x, releaseAlpha);
                wMod.rootGroup.position.y = lerp(wMod.rootGroup.position.y, this._restRootPos.y, releaseAlpha);
                wMod.rootGroup.position.z = lerp(wMod.rootGroup.position.z, this._restRootPos.z, releaseAlpha);
                this._wasAiming = this.isAiming;
                return;
            }

            if (!this.isAiming || !this._restRootPos) {
                this._wasAiming = this.isAiming;
                return;
            }

            const cfg = MOUNT_CONFIGS[this.activeWeaponId] || MOUNT_CONFIGS.M4A1;
            const adsOff = cfg.adsOffset || { x: 0, y: 0, z: -0.04 };

            wMod.rootGroup.updateMatrixWorld(true);
            this._sightCenterAnchor.getWorldPosition(this._tmpOrigin);

            const parentObj = wMod.rootGroup.parent;
            if (parentObj && typeof parentObj.worldToLocal === 'function') {
                parentObj.worldToLocal(this._tmpOrigin);
            }

            const desiredX = this._restRootPos.x - this._tmpOrigin.x + adsOff.x;
            const desiredY = this._restRootPos.y - this._tmpOrigin.y + adsOff.y;
            const desiredZ = Math.min(this._restRootPos.z, this._restRootPos.z - this._tmpOrigin.z + adsOff.z);

            const alpha = clamp(1 - Math.exp(-20 * dt), 0, 1);
            wMod.rootGroup.position.x = lerp(wMod.rootGroup.position.x, desiredX, alpha);
            wMod.rootGroup.position.y = lerp(wMod.rootGroup.position.y, desiredY, alpha);
            wMod.rootGroup.position.z = lerp(wMod.rootGroup.position.z, desiredZ, alpha);

            this._wasAiming = this.isAiming;
        }

        _updateScopeReticleAndFov(dt) {
            const phase = GameState && typeof GameState.get === 'function'
                ? String(GameState.get('phase', 'lobby')).toLowerCase()
                : 'lobby';
            const inCombat = phase === 'combat';
            const isSniper = inCombat && this.activeWeaponId === 'AX50' && this._isSniperScopeEquipped();
            const showReticleOverlay = Boolean(this.isAiming && isSniper);

            if (this._scopeOverlayEl) {
                this._scopeOverlayEl.style.display = showReticleOverlay ? 'flex' : 'none';
            }

            if (this.camera && typeof this.camera.fov === 'number') {
                if (this._baseFov === null) {
                    this._baseFov = this.camera.fov;
                }
                const cfg = MOUNT_CONFIGS[this.activeWeaponId] || MOUNT_CONFIGS.M4A1;
                const factor = typeof cfg.fovFactor === 'number' ? cfg.fovFactor : 0.78;
                const minFov = isSniper ? 24 : 38;

                const targetFov = (inCombat && this.isAiming)
                    ? Math.max(minFov, this._baseFov * factor)
                    : this._baseFov;

                const nextFov = lerp(this.camera.fov, targetFov, clamp(1 - Math.exp(-16 * dt), 0, 1));
                if (Math.abs(nextFov - this.camera.fov) > 0.01) {
                    this.camera.fov = nextFov;
                    if (typeof this.camera.updateProjectionMatrix === 'function') {
                        this.camera.updateProjectionMatrix();
                    }
                }
            }

            if (this._holoReticleMesh && this._holoReticleMesh.visible) {
                const pulse = 1.0 + Math.sin(performance.now() * 0.012) * 0.035;
                this._holoReticleMesh.scale.setScalar(pulse);
            }
        }

        _updatePeq15LaserAndDot(dt) {
            if (!this._laserGroup || !this._laserGroup.visible || !this._laserBeam) {
                if (this._laserDotGroup) this._laserDotGroup.visible = false;
                return;
            }

            this._laserGroup.updateMatrixWorld(true);
            this._laserBeam.getWorldPosition(this._tmpOrigin);

            this._tmpDir.set(0, 0, -1);
            this._laserBeam.parent.localToWorld(this._tmpDir).sub(this._tmpOrigin).normalize();

            let beamLen = 45;
            let hitPoint = null;
            let hitNormal = null;

            if (this.physics && typeof this.physics.raycastCombat === 'function') {
                const res = this.physics.raycastCombat(this._tmpOrigin, this._tmpDir, {
                    maxDistance: 90,
                    checkEnemies: true,
                    checkExplosives: true,
                    checkWorld: true
                });
                if (res && typeof res.distance === 'number' && res.distance > 0) {
                    beamLen = clamp(res.distance, 0.15, 90);
                    if (res.point) {
                        this._tmpHit.set(res.point.x, res.point.y, res.point.z);
                        hitPoint = this._tmpHit;
                    }
                    if (res.normal) {
                        this._tmpNormal.set(res.normal.x, res.normal.y, res.normal.z).normalize();
                        hitNormal = this._tmpNormal;
                    }
                }
            }

            this._laserBeam.scale.set(1, 1, beamLen);
            if (this._laserCoreBeam) {
                this._laserCoreBeam.scale.set(1, 1, beamLen);
            }

            const shimmer = 0.88 + Math.sin(performance.now() * 0.028) * 0.12;
            if (this._laserBeamMat) this._laserBeamMat.opacity = 0.36 * shimmer;
            if (this._laserCoreMat) this._laserCoreMat.opacity = 0.72 * shimmer;

            if (this._laserDotGroup) {
                if (hitPoint) {
                    this._laserDotGroup.visible = true;
                    this._laserDotGroup.position.copy(hitPoint);
                    if (hitNormal) {
                        this._laserDotGroup.position.addScaledVector(hitNormal, 0.004);
                    }

                    const dotScale = clamp(0.75 + beamLen * 0.022, 0.75, 2.4) * shimmer;
                    if (this._laserDotCore) {
                        this._laserDotCore.scale.setScalar(dotScale);
                    }
                    if (this._laserDotFlareSprite) {
                        const flareSize = 0.068 * dotScale;
                        this._laserDotFlareSprite.scale.set(flareSize, flareSize, 1);
                    }
                    if (this._laserDotLight) {
                        this._laserDotLight.intensity = 1.45 * shimmer;
                    }
                } else {
                    this._laserDotGroup.visible = false;
                }
            }
        }

        setWeapon(weaponId) {
            if (!weaponId) return;
            this.activeWeaponId = String(weaponId);
            this._restRootTargetId = null;
            this._syncAttachmentsFromState();
            this._reparentToActiveWeapon();
        }

        setAttachments(patch) {
            if (!patch) return;
            if (patch.optic !== undefined) this.opticId = String(patch.optic || 'none');
            if (patch.laser !== undefined) this.laserId = String(patch.laser || 'none');
            this._reparentToActiveWeapon();
        }

        setAiming(aiming) {
            this.isAiming = Boolean(aiming);
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            if (Events.WEAPON_EQUIP) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_EQUIP, (payload) => {
                        const wId = payload && (payload.weaponId || payload.id);
                        if (wId) this.setWeapon(wId);
                    })
                );
            }

            if (Events.GUNSMITH_ATTACHMENT_CHANGE) {
                this._unsubscribers.push(
                    EventBus.on(Events.GUNSMITH_ATTACHMENT_CHANGE, (payload) => {
                        if (payload) {
                            this.setAttachments(payload);
                        } else {
                            this._syncAttachmentsFromState();
                            this._reparentToActiveWeapon();
                        }
                    })
                );
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(
                    EventBus.on(Events.STATE_CHANGED, (payload) => {
                        if (!payload || typeof payload.path !== 'string') return;
                        if (payload.path.indexOf('gunsmith.') === 0 || payload.path === 'phase') {
                            this._syncAttachmentsFromState();
                            this._reparentToActiveWeapon();
                        }
                    })
                );
            }
        }

        update(deltaTime) {
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            this._reparentToActiveWeapon();
            this._alignAdsToOpticalCenter(dt);
            this._updateScopeReticleAndFov(dt);
            this._updatePeq15LaserAndDot(dt);
        }

        clear() {
            this._restoreHiddenIronSights();
            this._restRootTargetId = null;

            if (this._opticGroup && this._opticGroup.parent) {
                this._opticGroup.parent.remove(this._opticGroup);
            }
            if (this._laserGroup && this._laserGroup.parent) {
                this._laserGroup.parent.remove(this._laserGroup);
            }
            if (this._laserDotGroup && this._laserDotGroup.parent) {
                this._laserDotGroup.parent.remove(this._laserDotGroup);
            }

            this._opticGroup = null;
            this._holoAssembly = null;
            this._sniperScopeAssembly = null;
            this._holoReticleMesh = null;
            this._sightCenterAnchor = null;

            this._laserGroup = null;
            this._laserBeam = null;
            this._laserCoreBeam = null;
            this._laserBeamMat = null;
            this._laserCoreMat = null;
            this._laserDotGroup = null;
            this._laserDotCore = null;
            this._laserDotFlareSprite = null;
            this._laserDotFlareMat = null;
            this._laserDotLight = null;

            for (let i = 0; i < this._geometries.length; i++) {
                if (this._geometries[i] && typeof this._geometries[i].dispose === 'function') {
                    this._geometries[i].dispose();
                }
            }
            this._geometries = [];

            for (let i = 0; i < this._textures.length; i++) {
                if (this._textures[i] && typeof this._textures[i].dispose === 'function') {
                    this._textures[i].dispose();
                }
            }
            this._textures = [];

            for (let i = 0; i < this._materials.length; i++) {
                if (this._materials[i] && typeof this._materials[i].dispose === 'function') {
                    this._materials[i].dispose();
                }
            }
            this._materials = [];
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clear();
            if (this._scopeOverlayEl && this._scopeOverlayEl.parentNode) {
                this._scopeOverlayEl.parentNode.removeChild(this._scopeOverlayEl);
            }
            this._scopeOverlayEl = null;
            this.initialized = false;
        }
    }

    const opticsLaserInstance = new WeaponOpticsLaser();

    const moduleExport = {
        WeaponOpticsLaserClass: WeaponOpticsLaser,
        instance: opticsLaserInstance
    };

    TacticalWarfare.WeaponOpticsLaser = opticsLaserInstance;
    TacticalWarfare.registerModule('18_weapon_optics_laser', moduleExport);
})(window);
