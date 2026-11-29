(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('31_ui_lobby_3d.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const LOBBY_3D_CONFIG = Object.freeze({
        stagePosition: Object.freeze({ x: 0, y: 0.05, z: 21.5 }),
        cameraOffset: Object.freeze({ x: 1.55, y: 1.66, z: 2.15 }),
        turntableSpinSpeed: 0.36,
        orbitBobSpeed: 0.75,
        weaponDisplayScale: Object.freeze({
            M4A1: 1.5,
            MP5: 1.6,
            AX50: 1.38,
            X16: 1.8
        }),
        weaponMountOffsets: Object.freeze({
            M4A1: Object.freeze({
                optic: Object.freeze({ x: 0, y: 0.056, z: -0.02 }),
                laser: Object.freeze({ x: 0.036, y: 0.012, z: -0.24 })
            }),
            MP5: Object.freeze({
                optic: Object.freeze({ x: 0, y: 0.054, z: -0.01 }),
                laser: Object.freeze({ x: 0.034, y: 0.010, z: -0.21 })
            }),
            AX50: Object.freeze({
                optic: Object.freeze({ x: 0, y: 0.062, z: -0.04 }),
                laser: Object.freeze({ x: 0.038, y: 0.014, z: -0.34 })
            }),
            X16: Object.freeze({
                optic: Object.freeze({ x: 0, y: 0.046, z: -0.01 }),
                laser: Object.freeze({ x: 0.026, y: 0.004, z: -0.13 })
            })
        })
    });

    function clamp(val, minVal, maxVal) {
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    class UiLobby3d {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.camera = null;

            this.lobbyGroup = null;
            this.turntableGroup = null;
            this.showcaseSpotLight = null;
            this.rimLight = null;
            this.activeShowcaseWeaponId = 'M4A1';
            this.attachments = {
                optic: 'red_dot',
                laser: 'peq_red'
            };

            this._weaponPreviewMeshes = new Map();
            this._weaponAttachmentSlots = new Map();
            this._materials = null;

            this.active = true;
            this._elapsed = 0;
            this._unsubscribers = [];
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('31_ui_lobby_3d.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;
            this.camera = opts.camera || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getCamera()) || null;

            if (!this.scene) {
                throw new Error('31_ui_lobby_3d.js 找不到有效的 Three.js Scene');
            }

            this.clear();

            if (GameState && typeof GameState.get === 'function') {
                this.activeShowcaseWeaponId = GameState.get('weapon.currentId', null)
                    || GameState.get('weapons.activeId', 'M4A1')
                    || 'M4A1';
                const phase = GameState.get('phase', 'lobby');
                this.active = phase === 'lobby' || phase === 'menu';

                const savedOptic = GameState.get('gunsmith.optic', null);
                const savedLaser = GameState.get('gunsmith.laser', null);
                if (savedOptic !== undefined) this.attachments.optic = savedOptic;
                if (savedLaser !== undefined) this.attachments.laser = savedLaser;
            }

            this._buildMaterials();
            this._buildLobbyStage();
            this._buildWeaponPreviews();
            this.setShowcaseWeapon(this.activeShowcaseWeaponId);
            this.setAttachments(this.attachments);
            this.setActive(this.active);

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        _buildMaterials() {
            const THREE = global.THREE;
            this._materials = {
                pedestalBase: new THREE.MeshStandardMaterial({
                    color: 0x171a1d,
                    roughness: 0.48,
                    metalness: 0.76
                }),
                pedestalSteel: new THREE.MeshStandardMaterial({
                    color: 0x2f353b,
                    roughness: 0.36,
                    metalness: 0.84
                }),
                pedestalTrim: new THREE.MeshStandardMaterial({
                    color: 0x7c8759,
                    roughness: 0.45,
                    metalness: 0.45
                }),
                gunMetal: new THREE.MeshStandardMaterial({
                    color: 0x23272c,
                    roughness: 0.32,
                    metalness: 0.88
                }),
                gunTan: new THREE.MeshStandardMaterial({
                    color: 0x8a7556,
                    roughness: 0.52,
                    metalness: 0.42
                }),
                opticHousing: new THREE.MeshStandardMaterial({
                    color: 0x1c1f24,
                    roughness: 0.35,
                    metalness: 0.85
                }),
                opticGlass: new THREE.MeshStandardMaterial({
                    color: 0x6b9ac4,
                    roughness: 0.12,
                    metalness: 0.2,
                    transparent: true,
                    opacity: 0.65
                }),
                laserRed: new THREE.MeshBasicMaterial({
                    color: 0xd93829
                }),
                laserGreen: new THREE.MeshBasicMaterial({
                    color: 0x4da65a
                })
            };
        }

        _buildLobbyStage() {
            const THREE = global.THREE;
            const pos = LOBBY_3D_CONFIG.stagePosition;

            this.lobbyGroup = new THREE.Group();
            this.lobbyGroup.name = 'UiLobby3dStage';
            this.lobbyGroup.position.set(pos.x, pos.y, pos.z);
            this.scene.add(this.lobbyGroup);

            // 重型戰術展示底盤
            const baseGeo = new THREE.CylinderGeometry(1.18, 1.38, 0.14, 32);
            const baseMesh = new THREE.Mesh(baseGeo, this._materials.pedestalBase);
            baseMesh.position.set(0, 0.07, 0);
            baseMesh.receiveShadow = true;
            this.lobbyGroup.add(baseMesh);

            // 橄欖戰術外圈環
            const ringGeo = new THREE.TorusGeometry(1.22, 0.018, 10, 36);
            ringGeo.rotateX(Math.PI / 2);
            const ringMesh = new THREE.Mesh(ringGeo, this._materials.pedestalTrim);
            ringMesh.position.set(0, 0.145, 0);
            this.lobbyGroup.add(ringMesh);

            // 四組支撐腳座
            const footGeo = new THREE.BoxGeometry(0.14, 0.06, 0.24);
            for (let i = 0; i < 4; i = i + 1) {
                const angle = (Math.PI * 0.5) * i + Math.PI * 0.25;
                const foot = new THREE.Mesh(footGeo, this._materials.pedestalSteel);
                foot.position.set(Math.cos(angle) * 1.16, 0.03, Math.sin(angle) * 1.16);
                foot.rotation.y = -angle;
                this.lobbyGroup.add(foot);
            }

            // 中央立柱與托臂
            const standGeo = new THREE.CylinderGeometry(0.065, 0.09, 0.72, 16);
            const standMesh = new THREE.Mesh(standGeo, this._materials.pedestalSteel);
            standMesh.position.set(0, 0.5, 0);
            this.lobbyGroup.add(standMesh);

            const cradleGeo = new THREE.BoxGeometry(0.05, 0.09, 0.34);
            const cradleMesh = new THREE.Mesh(cradleGeo, this._materials.pedestalBase);
            cradleMesh.position.set(0, 0.86, 0);
            this.lobbyGroup.add(cradleMesh);

            // 旋轉展示盤群組
            this.turntableGroup = new THREE.Group();
            this.turntableGroup.name = 'LobbyWeaponTurntable';
            this.turntableGroup.position.set(0, 0.98, 0);
            this.lobbyGroup.add(this.turntableGroup);

            // 暖白主聚光燈 + 側邊輪廓燈
            const spot = new THREE.PointLight(0xffe4b5, 3.4, 11, 1.4);
            spot.position.set(1.35, 2.25, 1.35);
            this.showcaseSpotLight = spot;
            this.lobbyGroup.add(spot);

            const rim = new THREE.PointLight(0x9bb384, 1.6, 9, 1.6);
            rim.position.set(-1.5, 1.6, -1.2);
            this.rimLight = rim;
            this.lobbyGroup.add(rim);
        }

        _createOpticMesh(opticId) {
            const THREE = global.THREE;
            if (!opticId || opticId === 'none' || opticId === 'iron') {
                return null;
            }

            const group = new THREE.Group();
            group.name = 'LobbyOptic_' + opticId;

            const isScope = opticId === 'sniper_scope' || opticId === 'scope_4x';
            const isHolo = opticId === 'holo';

            const baseGeo = new THREE.BoxGeometry(0.044, 0.012, isScope ? 0.14 : 0.065);
            const baseMesh = new THREE.Mesh(baseGeo, this._materials.opticHousing);
            baseMesh.position.set(0, 0.006, 0);
            group.add(baseMesh);

            if (isScope) {
                const tubeGeo = new THREE.CylinderGeometry(0.022, 0.02, 0.19, 14);
                tubeGeo.rotateX(Math.PI / 2);
                const tubeMesh = new THREE.Mesh(tubeGeo, this._materials.opticHousing);
                tubeMesh.position.set(0, 0.032, 0);
                group.add(tubeMesh);

                const lensGeo = new THREE.CircleGeometry(0.018, 14);
                const lensMesh = new THREE.Mesh(lensGeo, this._materials.opticGlass);
                lensMesh.position.set(0, 0.032, -0.096);
                lensMesh.rotation.y = Math.PI;
                group.add(lensMesh);
            } else {
                const hoodGeo = new THREE.BoxGeometry(isHolo ? 0.046 : 0.038, 0.028, isHolo ? 0.055 : 0.042);
                const hoodMesh = new THREE.Mesh(hoodGeo, this._materials.opticHousing);
                hoodMesh.position.set(0, 0.024, 0);
                group.add(hoodMesh);

                const windowGeo = new THREE.PlaneGeometry(isHolo ? 0.034 : 0.028, 0.02);
                const windowMesh = new THREE.Mesh(windowGeo, this._materials.opticGlass);
                windowMesh.position.set(0, 0.025, -(isHolo ? 0.028 : 0.022));
                windowMesh.rotation.y = Math.PI;
                group.add(windowMesh);
            }

            return group;
        }

        _createLaserMesh(laserId) {
            const THREE = global.THREE;
            if (!laserId || laserId === 'none') {
                return null;
            }

            const group = new THREE.Group();
            group.name = 'LobbyLaser_' + laserId;

            const boxGeo = new THREE.BoxGeometry(0.026, 0.024, 0.072);
            const boxMesh = new THREE.Mesh(boxGeo, this._materials.opticHousing);
            group.add(boxMesh);

            const isGreen = laserId === 'peq_green' || laserId === 'laser_green';
            const beamMat = isGreen ? this._materials.laserGreen : this._materials.laserRed;
            const emitterGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.012, 8);
            emitterGeo.rotateX(Math.PI / 2);
            const emitterMesh = new THREE.Mesh(emitterGeo, beamMat);
            emitterMesh.position.set(0, 0.003, -0.04);
            group.add(emitterMesh);

            return group;
        }

        _createWeaponShowcaseModel(weaponId) {
            const THREE = global.THREE;
            const grp = new THREE.Group();
            grp.name = 'LobbyPreview_' + weaponId;

            const scale = LOBBY_3D_CONFIG.weaponDisplayScale[weaponId] || 1.5;
            grp.scale.set(scale, scale, scale);

            const receiverLen = weaponId === 'AX50' ? 0.42 : (weaponId === 'X16' ? 0.18 : 0.28);
            const receiverGeo = new THREE.BoxGeometry(0.055, 0.068, receiverLen);
            const receiver = new THREE.Mesh(receiverGeo, this._materials.gunMetal);
            grp.add(receiver);

            const barrelLen = weaponId === 'AX50' ? 0.52 : (weaponId === 'X16' ? 0.12 : 0.30);
            const hgGeo = new THREE.BoxGeometry(0.06, 0.062, barrelLen * 0.75);
            const hg = new THREE.Mesh(hgGeo, this._materials.gunTan);
            hg.position.set(0, 0.004, -(receiverLen * 0.5 + barrelLen * 0.37));
            grp.add(hg);

            const barrelGeo = new THREE.CylinderGeometry(0.015, 0.017, barrelLen, 12);
            barrelGeo.rotateX(Math.PI / 2);
            const barrel = new THREE.Mesh(barrelGeo, this._materials.gunMetal);
            barrel.position.set(0, 0.008, -(receiverLen * 0.5 + barrelLen * 0.55));
            grp.add(barrel);

            const gripGeo = new THREE.BoxGeometry(0.038, 0.10, 0.048);
            const grip = new THREE.Mesh(gripGeo, this._materials.gunMetal);
            grip.position.set(0, -0.078, receiverLen * 0.25);
            grip.rotation.x = 0.25;
            grp.add(grip);

            if (weaponId !== 'X16') {
                const magGeo = new THREE.BoxGeometry(0.04, 0.14, 0.075);
                const mag = new THREE.Mesh(magGeo, this._materials.gunTan);
                mag.position.set(0, -0.095, -0.02);
                mag.rotation.x = weaponId === 'MP5' ? 0.18 : -0.1;
                grp.add(mag);
            }

            if (weaponId !== 'X16') {
                const stockGeo = new THREE.BoxGeometry(0.05, 0.09, 0.22);
                const stock = new THREE.Mesh(stockGeo, this._materials.gunTan);
                stock.position.set(0, -0.015, receiverLen * 0.5 + 0.09);
                grp.add(stock);
            }

            // 可拆裝配件槽位掛點（不寫死在特定槍型上）
            const mounts = LOBBY_3D_CONFIG.weaponMountOffsets[weaponId] || LOBBY_3D_CONFIG.weaponMountOffsets.M4A1;
            const opticMount = new THREE.Group();
            opticMount.name = 'OpticMount_' + weaponId;
            opticMount.position.set(mounts.optic.x, mounts.optic.y, mounts.optic.z);
            grp.add(opticMount);

            const laserMount = new THREE.Group();
            laserMount.name = 'LaserMount_' + weaponId;
            laserMount.position.set(mounts.laser.x, mounts.laser.y, mounts.laser.z);
            grp.add(laserMount);

            this._weaponAttachmentSlots.set(weaponId, {
                opticMount: opticMount,
                laserMount: laserMount
            });

            grp.rotation.set(0.06, Math.PI * 0.5, 0);
            return grp;
        }

        _rebuildSlotVisual(weaponId, slotName, attachmentId) {
            const slotInfo = this._weaponAttachmentSlots.get(weaponId);
            if (!slotInfo) return;

            const mount = slotName === 'optic' ? slotInfo.opticMount : slotInfo.laserMount;
            if (!mount) return;

            while (mount.children.length > 0) {
                mount.remove(mount.children[0]);
            }

            const mesh = slotName === 'optic'
                ? this._createOpticMesh(attachmentId)
                : this._createLaserMesh(attachmentId);

            if (mesh) {
                mount.add(mesh);
            }
        }

        setAttachments(nextAttachments) {
            const current = nextAttachments || {};
            if ('optic' in current) {
                this.attachments.optic = current.optic;
            }
            if ('laser' in current) {
                this.attachments.laser = current.laser;
            }

            this._weaponAttachmentSlots.forEach((_slot, weaponId) => {
                this._rebuildSlotVisual(weaponId, 'optic', this.attachments.optic);
                this._rebuildSlotVisual(weaponId, 'laser', this.attachments.laser);
            });
        }

        setSlotAttachment(slotName, attachmentId) {
            if (slotName !== 'optic' && slotName !== 'laser') return;
            this.attachments[slotName] = attachmentId;
            this._weaponAttachmentSlots.forEach((_slot, weaponId) => {
                this._rebuildSlotVisual(weaponId, slotName, attachmentId);
            });
        }

        _buildWeaponPreviews() {
            const ids = ['M4A1', 'MP5', 'AX50', 'X16'];
            for (let i = 0; i < ids.length; i = i + 1) {
                const id = ids[i];
                const model = this._createWeaponShowcaseModel(id);
                model.visible = false;
                this.turntableGroup.add(model);
                this._weaponPreviewMeshes.set(id, model);
            }
        }

        _bindEvents() {
            if (!EventBus || !Events) {
                return;
            }

            if (Events.WEAPON_EQUIP) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_EQUIP, (payload) => {
                        const wId = payload && (payload.weaponId || payload.id);
                        if (wId) {
                            this.setShowcaseWeapon(wId);
                        }
                    })
                );
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(
                    EventBus.on(Events.STATE_CHANGED, (payload) => {
                        if (!payload || typeof payload.path !== 'string') return;
                        if (payload.path === 'gunsmith.optic') {
                            this.setSlotAttachment('optic', payload.value);
                        } else if (payload.path === 'gunsmith.laser') {
                            this.setSlotAttachment('laser', payload.value);
                        }
                    })
                );
            }

            if (Events.GAME_START) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_START, () => {
                        this.setActive(false);
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        const phase = GameState && typeof GameState.get === 'function'
                            ? GameState.get('phase', 'lobby')
                            : 'lobby';
                        this.setActive(phase === 'lobby' || phase === 'menu');
                    })
                );
            }
        }

        setShowcaseWeapon(weaponId) {
            const targetId = this._weaponPreviewMeshes.has(weaponId) ? weaponId : 'M4A1';
            this.activeShowcaseWeaponId = targetId;

            this._weaponPreviewMeshes.forEach((mesh, id) => {
                if (mesh) {
                    mesh.visible = id === targetId;
                }
            });
        }

        setActive(active) {
            this.active = Boolean(active);
            if (this.lobbyGroup) {
                this.lobbyGroup.visible = this.active;
            }
        }

        isActive() {
            return this.active;
        }

        update(deltaTime) {
            if (!this.active || !this.lobbyGroup) {
                return;
            }

            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            this._elapsed += dt;

            if (this.turntableGroup) {
                this.turntableGroup.rotation.y += LOBBY_3D_CONFIG.turntableSpinSpeed * dt;
                this.turntableGroup.position.y = 0.98 + Math.sin(this._elapsed * 2.0) * 0.02;
            }

            if (this.camera) {
                const pos = LOBBY_3D_CONFIG.stagePosition;
                const off = LOBBY_3D_CONFIG.cameraOffset;
                const orbitAngle = Math.sin(this._elapsed * LOBBY_3D_CONFIG.orbitBobSpeed) * 0.25;

                const camX = pos.x + off.x * Math.cos(orbitAngle) - off.z * Math.sin(orbitAngle);
                const camZ = pos.z + off.x * Math.sin(orbitAngle) + off.z * Math.cos(orbitAngle);
                const camY = pos.y + off.y + Math.sin(this._elapsed * 1.3) * 0.035;

                this.camera.position.set(camX, camY, camZ);
                this.camera.lookAt(pos.x, pos.y + 0.96, pos.z);
                if (typeof this.camera.updateMatrixWorld === 'function') {
                    this.camera.updateMatrixWorld(true);
                }
            }
        }

        clear() {
            if (this.lobbyGroup && this.lobbyGroup.parent) {
                this.lobbyGroup.parent.remove(this.lobbyGroup);
            }
            this.lobbyGroup = null;
            this.turntableGroup = null;
            this.showcaseSpotLight = null;
            this.rimLight = null;
            this._weaponPreviewMeshes.clear();
            this._weaponAttachmentSlots.clear();

            if (this._materials) {
                const keys = Object.keys(this._materials);
                for (let i = 0; i < keys.length; i = i + 1) {
                    const mat = this._materials[keys[i]];
                    if (mat && typeof mat.dispose === 'function') {
                        mat.dispose();
                    }
                }
                this._materials = null;
            }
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

    const uiLobby3dInstance = new UiLobby3d();

    const moduleExport = {
        UiLobby3dClass: UiLobby3d,
        instance: uiLobby3dInstance,
        LOBBY_3D_CONFIG: LOBBY_3D_CONFIG
    };

    TacticalWarfare.UiLobby3d = uiLobby3dInstance;
    TacticalWarfare.registerModule('31_ui_lobby_3d', moduleExport);
})(window);
