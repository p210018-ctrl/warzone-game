// js/04_camera_rig_shake.js
(function (global) {
  'use strict';

  const TacticalWarfare = global.TacticalWarfare || null;
  const Events = (TacticalWarfare && TacticalWarfare.Events) || {};
  const EventBus = (TacticalWarfare && TacticalWarfare.EventBus) || null;

  const SHAKE_PRESETS = Object.freeze({
    fire_default: { trauma: 0.22, kickX: 0, kickY: 28, zoomPunch: 0.015 },
    fire_m4a1: { trauma: 0.20, kickX: 0, kickY: 26, zoomPunch: 0.012 },
    fire_mp5: { trauma: 0.16, kickX: 0, kickY: 20, zoomPunch: 0.010 },
    fire_ax50: { trauma: 0.56, kickX: 0, kickY: 78, zoomPunch: 0.045 },
    fire_x16: { trauma: 0.18, kickX: 0, kickY: 24, zoomPunch: 0.012 },
    dive_start: { trauma: 0.34, kickX: 0, kickY: -36, zoomPunch: -0.025 },
    dive_land: { trauma: 0.52, kickX: 0, kickY: 54, zoomPunch: 0.035 },
    slide_start: { trauma: 0.24, kickX: 0, kickY: 18, zoomPunch: -0.015 },
    prone_down: { trauma: 0.22, kickX: 0, kickY: 22, zoomPunch: 0.012 },
    jump_land: { trauma: 0.20, kickX: 0, kickY: 20, zoomPunch: 0.012 },
    player_hit: { trauma: 0.45, kickX: 0, kickY: 42, zoomPunch: 0.025 },
    explosion: { trauma: 0.85, kickX: 0, kickY: 95, zoomPunch: 0.06 }
  });

  /**
   * 簡易平滑 1D 雜訊（避免 Math.random() 造成生硬跳動）
   */
  function smoothNoise1D(x) {
    const xi = Math.floor(x);
    const xf = x - xi;
    const u = xf * xf * (3 - 2 * xf); // smoothstep

    const hash = (n) => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
      return (s - Math.floor(s)) * 2 - 1; // [-1, 1]
    };

    return hash(xi) * (1 - u) + hash(xi + 1) * u;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  /**
   * CameraRig - 支援平滑跟隨、預判偏移、Trauma 震動、後座力回彈與縮放
   */
  class CameraRig {
    constructor(options = {}) {
      // 視口尺寸
      this.viewportWidth = options.width || 1280;
      this.viewportHeight = options.height || 720;

      // 攝影機核心座標（世界座標）
      this.x = options.x || 0;
      this.y = options.y || 0;
      this.targetX = this.x;
      this.targetY = this.y;

      // 跟隨平滑係數（越大越緊跟，獨立於 FPS）
      this.followSmoothness = options.followSmoothness ?? 8.0;

      // 預判偏移（Look-ahead）
      this.lookAheadX = 0;
      this.lookAheadY = 0;
      this.lookAheadSmoothness = options.lookAheadSmoothness ?? 5.0;
      this._currentLookX = 0;
      this._currentLookY = 0;

      // 縮放（Zoom）
      this.zoom = options.zoom ?? 1.0;
      this.targetZoom = this.zoom;
      this.zoomSmoothness = options.zoomSmoothness ?? 6.0;
      this.zoomPunch = 0;
      this.zoomPunchDecay = options.zoomPunchDecay ?? 10.0;

      // 基礎旋轉（弧度）
      this.rotation = options.rotation ?? 0;

      // 世界邊界限制（選填：{ minX, minY, maxX, maxY }）
      this.bounds = options.bounds || null;

      // --- Trauma 震動參數（shake = trauma^2）---
      this.trauma = 0;
      this.traumaDecay = options.traumaDecay ?? 1.85; // 每秒衰減量
      this.maxShakeX = options.maxShakeX ?? 24;      // 最大水平震幅（px）
      this.maxShakeY = options.maxShakeY ?? 24;      // 最大垂直震幅（px）
      this.maxShakeAngle = options.maxShakeAngle ?? 0.045; // 最大旋轉震幅（rad）
      this.shakeFrequency = options.shakeFrequency ?? 30;  // 震動頻率
      this._noiseTime = 0;

      // 當前震動輸出
      this.shakeOffsetX = 0;
      this.shakeOffsetY = 0;
      this.shakeAngle = 0;

      // --- 方向性衝擊 / 後座力（彈簧阻尼模型）---
      this.kickX = 0;
      this.kickY = 0;
      this._kickVelX = 0;
      this._kickVelY = 0;
      this.kickStiffness = options.kickStiffness ?? 260;
      this.kickDamping = options.kickDamping ?? 20;

      // 最終合成結果（供渲染器讀取）
      this.finalX = this.x;
      this.finalY = this.y;
      this.finalZoom = this.zoom;
      this.finalRotation = this.rotation;

      this._unsubscribers = [];
      this._lastWasDiving = false;
      this._lastWasProne = false;
      this._lastWasSliding = false;
      this._lastWasGrounded = true;

      if (EventBus && Events) {
        this._bindGameEvents();
      }
    }

    _bindGameEvents() {
      const fireEvt = Events.WEAPON_FIRE || Events.FIRE_WEAPON || 'weapon:fire';
      if (EventBus.on) {
        this._unsubscribers.push(
          EventBus.on(fireEvt, (payload) => {
            const wId = payload && (payload.weaponId || payload.id);
            this.shakeOnFire(wId);
          })
        );

        if (Events.EXPLOSION_TRIGGERED) {
          this._unsubscribers.push(
            EventBus.on(Events.EXPLOSION_TRIGGERED, (payload) => {
              const scale = payload && typeof payload.intensity === 'number' ? payload.intensity : 1.0;
              this.triggerActionShake('explosion', scale);
            })
          );
        }

        if (Events.EXPLOSION) {
          this._unsubscribers.push(
            EventBus.on(Events.EXPLOSION, (payload) => {
              const scale = payload && typeof payload.intensity === 'number' ? payload.intensity : 1.0;
              this.triggerActionShake('explosion', scale);
            })
          );
        }

        if (Events.PLAYER_DAMAGE || Events.PLAYER_HIT) {
          const hitEvt = Events.PLAYER_DAMAGE || Events.PLAYER_HIT;
          this._unsubscribers.push(
            EventBus.on(hitEvt, (payload) => {
              const dmg = payload && typeof payload.damage === 'number' ? payload.damage : 25;
              const scale = clamp(dmg / 35, 0.45, 1.5);
              this.triggerActionShake('player_hit', scale);
            })
          );
        }
      }
    }

    /**
     * 相容外部呼叫 addShake(amount)
     */
    addShake(amount = 0.3, kickX = 0, kickY = 0) {
      this.addTrauma(amount);
      if (kickX || kickY) {
        this.kick(kickX, kickY);
      }
    }

    /**
     * 依動作名稱觸發震動（支援 fire / diveStart / diveLand / slide / prone / jumpLand / hit / explosion）
     */
    triggerActionShake(action, scale = 1.0) {
      const s = clamp(typeof scale === 'number' ? scale : 1.0, 0.1, 2.5);
      const key = String(action || '').toLowerCase();
      const preset = SHAKE_PRESETS[key] || SHAKE_PRESETS.fire_default;

      this.addTrauma(preset.trauma * s);
      if (preset.kickX || preset.kickY) {
        this.kick(preset.kickX * s, preset.kickY * s);
      }
      if (preset.zoomPunch) {
        this.punchZoom(preset.zoomPunch * s);
      }
    }

    /**
     * 開槍震動（依武器型號微調）
     */
    shakeOnFire(weaponId, scale = 1.0) {
      const id = String(weaponId || '').toUpperCase();
      const presetKey =
        id === 'AX50'
          ? 'fire_ax50'
          : id === 'MP5'
          ? 'fire_mp5'
          : id === 'X16'
          ? 'fire_x16'
          : id === 'M4A1'
          ? 'fire_m4a1'
          : 'fire_default';
      this.triggerActionShake(presetKey, scale);
    }

    /**
     * 飛撲起撲震動
     */
    shakeOnDiveStart(scale = 1.0) {
      this.triggerActionShake('dive_start', scale);
    }

    /**
     * 飛撲著地震動
     */
    shakeOnDiveLand(scale = 1.0) {
      this.triggerActionShake('dive_land', scale);
    }

    /**
     * 滑鏟／趴下／落地狀態變化震動偵測
     */
    syncMovementActionShakes(moveState) {
      if (!moveState) return;
      const isDiving = Boolean(moveState.isDiving);
      const isProne = Boolean(moveState.isProne);
      const isSliding = Boolean(moveState.isSliding);
      const isGrounded = moveState.isGrounded !== false;

      if (isDiving && !this._lastWasDiving) {
        this.shakeOnDiveStart(1.0);
      } else if (!isDiving && this._lastWasDiving && isGrounded) {
        this.shakeOnDiveLand(1.0);
      } else if (!this._lastWasGrounded && isGrounded && !isDiving) {
        this.triggerActionShake('jump_land', 0.85);
      }

      if (isProne && !this._lastWasProne && !this._lastWasDiving) {
        this.triggerActionShake('prone_down', 0.9);
      }

      if (isSliding && !this._lastWasSliding) {
        this.triggerActionShake('slide_start', 0.9);
      }

      this._lastWasDiving = isDiving;
      this._lastWasProne = isProne;
      this._lastWasSliding = isSliding;
      this._lastWasGrounded = isGrounded;
    }

    /**
     * 更新視口大小（視窗縮放時呼叫）
     */
    resize(width, height) {
      this.viewportWidth = width;
      this.viewportHeight = height;
    }

    /**
     * 設定跟隨目標（可傳入 { x, y } 或直接傳 x, y）
     */
    follow(targetOrX, y) {
      if (typeof targetOrX === 'object' && targetOrX !== null) {
        this.targetX = targetOrX.x;
        this.targetY = targetOrX.y;
      } else {
        this.targetX = targetOrX;
        this.targetY = y;
      }
    }

    /**
     * 立即跳轉至指定位置（不經平滑插值，適合切換場景）
     */
    snapTo(x, y) {
      this.x = x;
      this.y = y;
      this.targetX = x;
      this.targetY = y;
      this._currentLookX = 0;
      this._currentLookY = 0;
      this.finalX = x;
      this.finalY = y;
    }

    /**
     * 設定預判偏移（例如依照角色速度或準星方向偏移鏡頭）
     */
    setLookAhead(offsetX, offsetY) {
      this.lookAheadX = offsetX;
      this.lookAheadY = offsetY;
    }

    /**
     * 增加震動創傷值（建議範圍 0.1 ~ 1.0，會自動疊加並限制於 1.0）
     */
    addTrauma(amount = 0.4) {
      this.trauma = clamp(this.trauma + amount, 0, 1);
    }

    /**
     * 直接設定最低震動強度（避免短時間內重複觸發過度累加）
     */
    setTraumaMin(amount) {
      this.trauma = clamp(Math.max(this.trauma, amount), 0, 1);
    }

    /**
     * 方向性踢動 / 後座力（例如開槍往反方向推鏡頭、受擊頓挫）
     */
    kick(impulseX, impulseY) {
      this._kickVelX += impulseX;
      this._kickVelY += impulseY;
    }

    /**
     * 設定目標縮放倍率
     */
    setZoom(zoom) {
      this.targetZoom = Math.max(0.1, zoom);
    }

    /**
     * 瞬間縮放脈衝（正值放大、負值拉遠，會自動回彈至 0）
     */
    punchZoom(amount = 0.08) {
      this.zoomPunch += amount;
    }

    /**
     * 每幀更新（dt 單位：秒）
     */
    update(dt) {
      const clampedDt = Math.min(dt, 0.1); // 防止切分頁造成數值爆炸

      // 1. 平滑更新預判偏移
      const lookAlpha = 1 - Math.exp(-this.lookAheadSmoothness * clampedDt);
      this._currentLookX += (this.lookAheadX - this._currentLookX) * lookAlpha;
      this._currentLookY += (this.lookAheadY - this._currentLookY) * lookAlpha;

      // 2. 平滑跟隨目標
      const followAlpha = 1 - Math.exp(-this.followSmoothness * clampedDt);
      this.x += (this.targetX + this._currentLookX - this.x) * followAlpha;
      this.y += (this.targetY + this._currentLookY - this.y) * followAlpha;

      // 3. 邊界限制
      if (this.bounds) {
        const halfW = (this.viewportWidth * 0.5) / this.zoom;
        const halfH = (this.viewportHeight * 0.5) / this.zoom;
        const minX = this.bounds.minX + halfW;
        const maxX = this.bounds.maxX - halfW;
        const minY = this.bounds.minY + halfH;
        const maxY = this.bounds.maxY - halfH;

        this.x = minX <= maxX ? clamp(this.x, minX, maxX) : (this.bounds.minX + this.bounds.maxX) * 0.5;
        this.y = minY <= maxY ? clamp(this.y, minY, maxY) : (this.bounds.minY + this.bounds.maxY) * 0.5;
      }

      // 4. 更新縮放與縮放脈衝
      const zoomAlpha = 1 - Math.exp(-this.zoomSmoothness * clampedDt);
      this.zoom += (this.targetZoom - this.zoom) * zoomAlpha;
      this.zoomPunch *= Math.exp(-this.zoomPunchDecay * clampedDt);
      if (Math.abs(this.zoomPunch) < 0.0005) this.zoomPunch = 0;

      // 5. 更新彈簧後座力（Kick）
      const forceX = -this.kickStiffness * this.kickX - this.kickDamping * this._kickVelX;
      const forceY = -this.kickStiffness * this.kickY - this.kickDamping * this._kickVelY;
      this._kickVelX += forceX * clampedDt;
      this._kickVelY += forceY * clampedDt;
      this.kickX += this._kickVelX * clampedDt;
      this.kickY += this._kickVelY * clampedDt;

      // 6. 更新 Trauma 震動
      if (this.trauma > 0) {
        this._noiseTime += clampedDt * this.shakeFrequency;
        const shake = this.trauma * this.trauma; // 平方曲線讓震動收尾更自然

        this.shakeOffsetX = this.maxShakeX * shake * smoothNoise1D(this._noiseTime + 11.3);
        this.shakeOffsetY = this.maxShakeY * shake * smoothNoise1D(this._noiseTime + 47.9);
        this.shakeAngle = this.maxShakeAngle * shake * smoothNoise1D(this._noiseTime + 93.1);

        this.trauma = Math.max(0, this.trauma - this.traumaDecay * clampedDt);
      } else {
        this.shakeOffsetX = 0;
        this.shakeOffsetY = 0;
        this.shakeAngle = 0;
      }

      // 7. 合成最終變換數值
      this.finalX = this.x + this.kickX + this.shakeOffsetX;
      this.finalY = this.y + this.kickY + this.shakeOffsetY;
      this.finalZoom = Math.max(0.1, this.zoom + this.zoomPunch);
      this.finalRotation = this.rotation + this.shakeAngle;

      // 8. 若存在 3D 渲染相機，同步微幅俯仰／滾動震動
      const rendererCore = TacticalWarfare && TacticalWarfare.RendererCore;
      const cam = rendererCore && (typeof rendererCore.getCamera === 'function' ? rendererCore.getCamera() : rendererCore.camera);
      if (cam && cam.rotation && (this.trauma > 0 || Math.abs(this.kickY) > 0.01)) {
        const pitchShake = clamp((this.shakeOffsetY / Math.max(1, this.maxShakeY)) * 0.018 + (this.kickY / 1200), -0.04, 0.04);
        const rollShake = clamp(this.shakeAngle * 0.65, -0.035, 0.035);
        cam.rotation.x += pitchShake;
        cam.rotation.z += rollShake;
      }
    }

    /**
     * 套用至 HTML5 2D Canvas（於繪製世界物件前呼叫）
     */
    apply(ctx) {
      ctx.save();
      ctx.translate(this.viewportWidth * 0.5, this.viewportHeight * 0.5);
      ctx.rotate(this.finalRotation);
      ctx.scale(this.finalZoom, this.finalZoom);
      ctx.translate(-this.finalX, -this.finalY);
    }

    /**
     * 還原 Canvas 狀態（於繪製 UI 前呼叫）
     */
    reset(ctx) {
      ctx.restore();
    }

    /**
     * 取得純數值變換（供 Three.js / PixiJS / 自訂渲染器使用）
     */
    getTransform() {
      return {
        x: this.finalX,
        y: this.finalY,
        zoom: this.finalZoom,
        rotation: this.finalRotation,
        shakeX: this.shakeOffsetX,
        shakeY: this.shakeOffsetY,
        shakeAngle: this.shakeAngle
      };
    }

    /**
     * 螢幕座標轉世界座標（滑鼠瞄準、點擊拾取用）
     */
    screenToWorld(screenX, screenY) {
      const dx = (screenX - this.viewportWidth * 0.5) / this.finalZoom;
      const dy = (screenY - this.viewportHeight * 0.5) / this.finalZoom;
      const cos = Math.cos(-this.finalRotation);
      const sin = Math.sin(-this.finalRotation);
      return {
        x: dx * cos - dy * sin + this.finalX,
        y: dx * sin + dy * cos + this.finalY
      };
    }

    /**
     * 世界座標轉螢幕座標（標記血條、HUD 定位用）
     */
    worldToScreen(worldX, worldY) {
      const dx = worldX - this.finalX;
      const dy = worldY - this.finalY;
      const cos = Math.cos(this.finalRotation);
      const sin = Math.sin(this.finalRotation);
      return {
        x: (dx * cos - dy * sin) * this.finalZoom + this.viewportWidth * 0.5,
        y: (dx * sin + dy * cos) * this.finalZoom + this.viewportHeight * 0.5
      };
    }

    dispose() {
      for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
        if (typeof this._unsubscribers[i] === 'function') {
          this._unsubscribers[i]();
        }
      }
      this._unsubscribers = [];
    }
  }

  const cameraRigInstance = new CameraRig();

  // 掛載至全域（支援傳統 script 依序載入與 CommonJS）
  global.CameraRig = CameraRig;
  global.CameraRigShake = cameraRigInstance;

  if (TacticalWarfare) {
    TacticalWarfare.CameraRig = CameraRig;
    TacticalWarfare.CameraRigShake = cameraRigInstance;
    if (typeof TacticalWarfare.registerModule === 'function') {
      TacticalWarfare.registerModule('04_camera_rig_shake', {
        CameraRig: CameraRig,
        instance: cameraRigInstance,
        SHAKE_PRESETS: SHAKE_PRESETS
      });
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CameraRig;
  }
})(typeof window !== 'undefined' ? window : globalThis);
