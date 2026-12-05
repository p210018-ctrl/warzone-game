/**
 * 30_enemy_tactical_ai.js
 * 現代戰爭寫實風格戰術小隊 FPS 敵人 AI 系統（全面適配 27_enemy_upper_lower_ik）
 * PART 1 / 2：核心配置、27-IK 適配與手勢層、多層級感官與記憶預判、動態掩體評估、小隊協同與無線電系統
 */
(function (global) {
  'use strict';

  const TacticalWarfare = global.TacticalWarfare;
  if (!TacticalWarfare) {
    throw new Error('30_enemy_tactical_ai.js requires 01_event_bus_state.js');
  }

  const Events = TacticalWarfare.Events || {};
  const EventBus = TacticalWarfare.EventBus || null;

  const DEG2RAD = Math.PI / 180.0;
  const RAD2DEG = 180.0 / Math.PI;
  const TWO_PI = Math.PI * 2.0;

  // ===========================================================================
  // 1. 現代戰爭寫實戰術 AI 全域配置（與 27_enemy_upper_lower_ik 嚴格對齊）
  // ===========================================================================
  const AI_CONFIG = Object.freeze({
    // -------------------------------------------------------------------------
    // 與 27_enemy_upper_lower_ik (23) 步態閾值精準匹配：
    // 27 定義 walkToRunStartSpeed = 2.25, walkToRunEndSpeed = 3.15
    // crabMinLateralSpeed = 0.16, crabLateralToForwardRatio = 0.35
    // -------------------------------------------------------------------------
    locomotion: {
      patrolWalkSpeed: 1.55,          // 穩定巡邏走路（端平持槍）
      tacticalAdvanceSpeed: 1.98,     // 戒備推進走路（<= 2.25，維持精準舉槍）
      searchWalkSpeed: 1.82,          // 搜索最後已知位置（低速警戒）
      crouchMoveSpeed: 1.32,          // 蹲姿掩體內調整
      crabStrafeSpeed: 1.78,          // 純橫向戰術併步（精準觸發 27 Gather-First）
      peekSlideSpeed: 1.45,           // 掩體邊緣探頭橫移
      combatSprintSpeed: 3.65,        // 轉移掩體／側翼包抄奔跑（>= 3.15 觸發低姿斜向持槍）
      evadeSprintSpeed: 4.35,         // 躲避手榴彈／重火力緊急衝刺
      rollSpeed: 5.15,                // 戰術翻滾／撲倒轉移瞬時速度
      rollDuration: 0.62,             // 翻滾總時長（秒）
      rollCooldown: 3.40,             // 翻滾冷卻（避免機械式連滾）
      turnRateCombat: 9.5,            // 交戰時瞄準轉向速率 (rad/s)
      turnRatePatrol: 4.2,            // 巡邏時自然轉向速率 (rad/s)
      turnRateSprint: 7.2,            // 奔跑移動朝向插值速率
      bodyRadius: 0.42,               // 士兵碰撞半徑
      eyeHeightStand: 1.58,           // 站姿視線高度
      eyeHeightCrouch: 1.06,          // 蹲姿視線高度
      muzzleHeightStand: 1.34,        // 站姿槍口高度
      muzzleHeightCrouch: 0.92        // 蹲姿槍口高度
    },

    // -------------------------------------------------------------------------
    // 多層級感官限制（核心視野 + 餘光 + 光影/姿態/動態 + 聲學）
    // -------------------------------------------------------------------------
    sensory: {
      maxVisionRange: 62.0,           // 最大可視距離 (m)
      fovealHalfAngleDeg: 22.0,       // 核心視野半角（共 44° 高敏銳焦點區）
      peripheralHalfAngleDeg: 68.0,   // 周邊餘光半角（共 136° 邊緣感知區）
      verticalHalfAngleDeg: 42.0,     // 垂直視野半角
      closeSixthSenseRange: 3.2,      // 極近距離身體擦碰／氣流感知距離

      // 偵測累積與消退速率（0 -> 1.0 為完全鎖定）
      fovealDetectRate: 2.85,         // 核心視野極快鎖定（近中距離約 0.25~0.45 秒）
      peripheralDetectRate: 0.72,     // 餘光需持續暴露或大動作才會轉頭確認
      suspicionThreshold: 0.35,       // 進入「警戒／懷疑」門檻（停步張望、舉槍對向）
      alertThreshold: 0.92,           // 進入「確認交戰」門檻
      awarenessDecayRate: 0.22,       // 無刺激時的警戒衰減速率

      // 姿態與光影暴露係數
      stanceVisibility: {
        standing: 1.0,
        crouching: 0.66,
        prone: 0.36,
        peeking: 0.52
      },
      minLightFactor: 0.28,           // 全暗環境下最低視覺倍率
      movementVisibilityBoost: 0.55,  // 目標奔跑時額外顯眼度加成
      sprintNoiseBoost: 1.35,

      // 聲學感知半徑與不確定性（距離越遠，方位誤差越大）
      hearing: {
        gunshotUnsuppressed: 58.0,
        gunshotSuppressed: 17.5,
        explosion: 72.0,
        grenadeBounce: 13.5,
        footstepSprint: 16.0,
        footstepWalk: 7.2,
        footstepCrouch: 2.4,
        reloadClick: 8.5,
        bulletWhizRadius: 3.4,        // 子彈掠過耳邊距離
        baseDirectionErrorMeters: 1.4,
        maxDirectionErrorMeters: 7.5
      },

      // 記憶與「最後已知位置 (LKP)」預判
      memory: {
        lkpValidDuration: 18.0,       // LKP 有效追蹤秒數
        searchCommitDuration: 11.5,   // 脫離視線後主動推進搜索最長秒數
        predictionHorizonSec: 2.6,    // 依玩家脫離前速度向量外推預判秒數
        maxPredictionDist: 9.5,       // 單次預判外推最大距離
        radioShareDelayMin: 0.32,     // 小隊無線電情報傳遞最小延遲
        radioShareDelayMax: 0.78      // 避免全圖零延遲心靈感應
      }
    },

    // -------------------------------------------------------------------------
    // 動態空間掩體評估參數
    // -------------------------------------------------------------------------
    cover: {
      searchRadius: 20.0,             // 掩體掃描半徑
      sampleRings: [4.5, 8.5, 13.5, 18.5],
      anglesPerRing: 12,
      minCoverHeight: 0.85,           // 可提供蹲姿遮蔽的最低掩體高度
      fullCoverHeight: 1.55,          // 可提供站姿遮蔽的全高掩體高度
      peekLateralOffset: 0.74,        // 探頭側移距離 (m)
      peekTopOffset: 0.52,            // 低矮掩體起身探頭高度差
      minDistanceBetweenAllies: 2.6,  // 防止小隊擠在同一處掩體
      grenadeAvoidRadius: 7.8,        // 掩體評估避開手榴彈危險半徑
      reevaluateInterval: 1.25,       // 交戰中動態重評掩體週期 (s)
      flankedAngleThresholdDeg: 68.0  // 敵我連線與掩體法線夾角超過此值視為掩體遭側襲失效
    },

    // -------------------------------------------------------------------------
    // 武器射程曲線與點射／壓制節奏
    // -------------------------------------------------------------------------
    weapons: {
      assault_rifle: {
        name: 'AssaultRifle',
        minRange: 6.0,
        optimalRange: 22.0,
        maxRange: 52.0,
        magSize: 30,
        reloadTime: 2.35,
        fireInterval: 0.115,
        burstMin: 3,
        burstMax: 6,
        suppressBurstMin: 6,
        suppressBurstMax: 11,
        burstPauseMin: 0.42,
        burstPauseMax: 0.95,
        baseSpreadRad: 0.024,
        blindfireSpreadRad: 0.115,
        damage: 14,
        suppressionPerShot: 0.14
      },
      smg: {
        name: 'SMG',
        minRange: 2.0,
        optimalRange: 12.5,
        maxRange: 28.0,
        magSize: 32,
        reloadTime: 1.95,
        fireInterval: 0.085,
        burstMin: 4,
        burstMax: 8,
        suppressBurstMin: 8,
        suppressBurstMax: 14,
        burstPauseMin: 0.30,
        burstPauseMax: 0.72,
        baseSpreadRad: 0.036,
        blindfireSpreadRad: 0.145,
        damage: 11,
        suppressionPerShot: 0.11
      },
      dmr: {
        name: 'DMR',
        minRange: 14.0,
        optimalRange: 36.0,
        maxRange: 68.0,
        magSize: 15,
        reloadTime: 2.65,
        fireInterval: 0.32,
        burstMin: 1,
        burstMax: 3,
        suppressBurstMin: 3,
        suppressBurstMax: 5,
        burstPauseMin: 0.58,
        burstPauseMax: 1.20,
        baseSpreadRad: 0.011,
        blindfireSpreadRad: 0.090,
        damage: 26,
        suppressionPerShot: 0.18
      },
      lmg: {
        name: 'LMG',
        minRange: 10.0,
        optimalRange: 26.0,
        maxRange: 56.0,
        magSize: 75,
        reloadTime: 3.90,
        fireInterval: 0.095,
        burstMin: 7,
        burstMax: 14,
        suppressBurstMin: 12,
        suppressBurstMax: 22,
        burstPauseMin: 0.45,
        burstPauseMax: 0.95,
        baseSpreadRad: 0.034,
        blindfireSpreadRad: 0.130,
        damage: 13,
        suppressionPerShot: 0.22
      },
      shotgun: {
        name: 'Shotgun',
        minRange: 1.5,
        optimalRange: 8.0,
        maxRange: 18.0,
        magSize: 8,
        reloadTime: 2.60,
        fireInterval: 0.68,
        burstMin: 1,
        burstMax: 2,
        suppressBurstMin: 2,
        suppressBurstMax: 3,
        burstPauseMin: 0.40,
        burstPauseMax: 0.85,
        baseSpreadRad: 0.068,
        blindfireSpreadRad: 0.155,
        damage: 9,
        pellets: 6,
        suppressionPerShot: 0.20
      }
    },

    // -------------------------------------------------------------------------
    // 掩體攻防節奏、壓制值與投擲物威脅反應
    // -------------------------------------------------------------------------
    combat: {
      peekDurationMin: 0.95,
      peekDurationMax: 2.15,
      hideDurationMin: 0.70,
      hideDurationMax: 1.65,
      blindfireDurationMin: 0.85,
      blindfireDurationMax: 1.55,
      blindfireSuppressionThreshold: 0.48,  // 遭到中度壓制時偏向掩體盲射還擊
      heavySuppressionThreshold: 0.78,      // 遭到重度壓制觸發縮回或翻滾轉移
      suppressionDecayRate: 0.24,           // 壓制值每秒自然消退
      suppressionHitSpike: 0.46,            // 中彈瞬間壓制劇增
      suppressionNearMissSpike: 0.22,       // 子彈掠過掩體邊緣造成心理壓制
      grenadeDetectRadius: 9.2,             // 偵測手榴彈落點威脅半徑
      grenadeReactDelayMin: 0.14,           // 擬真反應延遲（非機器人零毫秒瞬閃）
      grenadeReactDelayMax: 0.34,
      flashbangBlindDuration: 3.6,          // 吃閃光彈失明時長
      grenadeThrowCooldownSquad: 9.5,       // 全隊共用投擲冷卻避免手榴彈雨
      grenadeThrowCooldownUnit: 16.0,
      grenadeMinRange: 6.5,
      grenadeMaxRange: 26.0,
      playerCampTimeForGrenade: 3.4         // 玩家在同一死角／掩體龜守超過此秒數誘發破片或閃光彈
    },

    // -------------------------------------------------------------------------
    // 小隊協同與無線電通訊
    // -------------------------------------------------------------------------
    squad: {
      maxSquadSize: 6,
      roleReassignInterval: 2.2,
      flankArcOffsetMin: 7.5,
      flankArcOffsetMax: 15.0,
      suppressorRatio: 0.42,          // 約 40% 分配為火力壓制組
      flankerRatio: 0.38,             // 約 40% 分配為側翼包抄組
      radioGlobalCooldown: 1.85,      // 全隊無線電防重疊冷卻
      radioUnitCooldown: 4.80,
      gestureDuration: 1.15
    }
  });

  // ===========================================================================
  // 2. 空間數學與 27-IK 座標系工具（嚴格採用 -Z 前向、+X 右向）
  // ===========================================================================
  const GeoMath = {
    clamp(val, min, max) {
      if (typeof val !== 'number' || Number.isNaN(val)) return min;
      return val < min ? min : (val > max ? max : val);
    },

    lerp(a, b, t) {
      return a + (b - a) * t;
    },

    expAlpha(rate, dt) {
      return 1.0 - Math.exp(-Math.max(0.0, rate) * Math.max(0.0001, dt));
    },

    randRange(min, max) {
      return min + Math.random() * (max - min);
    },

    randInt(min, max) {
      return Math.floor(min + Math.random() * (max - min + 1));
    },

    normalizeAngle(angle) {
      let a = angle;
      while (a > Math.PI) a -= TWO_PI;
      while (a < -Math.PI) a += TWO_PI;
      return a;
    },

    angleDelta(fromYaw, toYaw) {
      return GeoMath.normalizeAngle(toYaw - fromYaw);
    },

    moveAngleTowards(current, target, maxStep) {
      const diff = GeoMath.angleDelta(current, target);
      if (Math.abs(diff) <= maxStep) return GeoMath.normalizeAngle(target);
      return GeoMath.normalizeAngle(current + Math.sign(diff) * maxStep);
    },

    // 與 27_enemy_upper_lower_ik._classifyLocomotion 完全一致的朝向基底：
    // fwd = (-sin(yaw), -cos(yaw)), right = (cos(yaw), -sin(yaw))
    yawToForwardXZ(yaw) {
      return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
    },

    yawToRightXZ(yaw) {
      return { x: Math.cos(yaw), z: -Math.sin(yaw) };
    },

    directionToYaw(dx, dz) {
      if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) return 0.0;
      return Math.atan2(-dx, -dz);
    },

    distXZ(ax, az, bx, bz) {
      return Math.hypot(bx - ax, bz - az);
    },

    dist3D(a, b) {
      return Math.hypot((b.x - a.x), (b.y - a.y), (b.z - a.z));
    },

    normalizeXZ(x, z) {
      const len = Math.hypot(x, z);
      if (len < 1e-6) return { x: 0.0, z: -1.0, len: 0.0 };
      return { x: x / len, z: z / len, len: len };
    },

    pointToSegmentDistXZ(px, pz, ax, az, bx, bz) {
      const abx = bx - ax;
      const abz = bz - az;
      const abLenSq = abx * abx + abz * abz;
      if (abLenSq < 1e-6) return Math.hypot(px - ax, pz - az);
      const t = GeoMath.clamp(((px - ax) * abx + (pz - az) * abz) / abLenSq, 0.0, 1.0);
      const cx = ax + abx * t;
      const cz = az + abz * t;
      return Math.hypot(px - cx, pz - cz);
    },

    // 解算手榴彈／閃光彈擬真拋物線初速度（gravity > 0）
    solveBallisticVelocity(origin, target, flightTime, gravity) {
      const g = typeof gravity === 'number' && gravity > 0 ? gravity : 9.81;
      const t = GeoMath.clamp(flightTime, 0.45, 2.20);
      return {
        x: (target.x - origin.x) / t,
        y: (target.y - origin.y + 0.5 * g * t * t) / t,
        z: (target.z - origin.z) / t
      };
    }
  };

  // ===========================================================================
  // 3. 27_enemy_upper_lower_ik 全面適配橋接與無破壞性戰術姿態／手勢疊加層
  // ===========================================================================
  const GESTURE_TYPES = Object.freeze({
    NONE: 'none',
    ADVANCE: 'advance',     // 左手前揮：推進／包抄出發
    FLANK: 'flank',         // 左手畫弧指側翼：側翼迂迴
    HALT: 'halt',           // 左手舉拳：停止警戒／發現目標
    SUPPRESS: 'suppress',   // 左手下壓前指：火力壓制指定區域
    GRENADE: 'grenade',     // 投擲前舉臂拉環預警（給玩家明確視覺情報）
    RELOAD: 'reload'        // 換彈下壓護槍姿態
  });

  class IK27Adapter {
    constructor() {
      this._postState = new Map();
    }

    _getPostState(id) {
      let s = this._postState.get(id);
      if (!s) {
        s = {
          leanRoll: 0.0,
          leanOffsetX: 0.0,
          blindfireBlend: 0.0,
          reloadBlend: 0.0,
          rollAngle: 0.0,
          gestureType: GESTURE_TYPES.NONE,
          gestureTimer: 0.0,
          gestureDuration: 1.0,
          gestureBlend: 0.0
        };
        this._postState.set(id, s);
      }
      return s;
    }

    clearSoldier(id) {
      this._postState.delete(id);
    }

    clearAll() {
      this._postState.clear();
    }

    triggerGesture(soldierId, gestureType, duration) {
      if (!soldierId) return;
      const ps = this._getPostState(soldierId);
      ps.gestureType = gestureType || GESTURE_TYPES.NONE;
      ps.gestureDuration = Math.max(0.45, duration || AI_CONFIG.squad.gestureDuration);
      ps.gestureTimer = ps.gestureDuration;
    }

    /**
     * 根據 AI 當幀運動意圖構建 100% 符合 27_enemy_upper_lower_ik (23) 的 ikContext，
     * 並同步寫入 soldier 屬性確保兩種調用路徑（單兵 updateSoldier 或 updateBatch）皆完全一致。
     */
    buildContextAndSyncSoldier(soldier, agent) {
      const yaw = agent.yaw;
      const fwd = GeoMath.yawToForwardXZ(yaw);
      const right = GeoMath.yawToRightXZ(yaw);

      const vx = agent.velocity.x;
      const vz = agent.velocity.z;
      const speed = Math.hypot(vx, vz);

      let forwardSpeed = vx * fwd.x + vz * fwd.z;
      let rightSpeed = vx * right.x + vz * right.z;

      // 精準步態模式判定（確保走路端槍、跑步低姿斜向持槍、橫移鎖穩瞄準線）
      const posture = agent.posture;
      const isRolling = agent.rollTimer > 0.0;
      const isCrouching = posture === 'crouch' && !isRolling;
      const isSliding = isRolling || posture === 'slide';

      // 判定是否應進入 27 的純橫向 Gather-First 併步
      const absR = Math.abs(rightSpeed);
      const absF = Math.abs(forwardSpeed);
      const wantCrab = !isRolling && (
        agent.locomotionMode === 'crab' ||
        agent.locomotionMode === 'peek_strafe' ||
        (agent.hasVisualTarget && speed > 0.22 && absR >= 0.24 && absR >= absF * 0.55)
      );

      let isStrafing = false;
      let isWalking = false;
      let isRunning = false;
      let isSprinting = false;

      if (wantCrab && absR >= 0.16) {
        isStrafing = true;
        // 避免斜向速度雜訊干擾 27 的 crab 門檻
        if (absF < absR * 0.45) forwardSpeed = 0.0;
      } else if (!isCrouching && !isSliding && speed > 0.12) {
        if (
          agent.locomotionMode === 'sprint' ||
          agent.locomotionMode === 'flank_sprint' ||
          agent.locomotionMode === 'evade' ||
          speed >= 3.05
        ) {
          isRunning = true;
          isSprinting = true;
        } else {
          // 巡邏、戒備推進、搜索與開火移動明確鎖定為 27 的自然走路端槍步態
          isWalking = true;
        }
      }

      // 寫回 soldier 物件欄位供 27 與引擎其餘模組讀取
      if (!soldier.velocity) soldier.velocity = { x: 0, y: 0, z: 0 };
      soldier.velocity.x = vx;
      soldier.velocity.y = agent.velocity.y || 0;
      soldier.velocity.z = vz;
      soldier.moveSpeed = speed;
      soldier.rightSpeed = rightSpeed;
      soldier.yaw = yaw;
      soldier.isCrouching = isCrouching;
      soldier.isSliding = isSliding;
      soldier.isStrafing = isStrafing;
      soldier.isWalking = isWalking;
      soldier.isRunning = isRunning;
      soldier.isSprinting = isSprinting;

      if (soldier.rootGroup && soldier.rootGroup.rotation) {
        soldier.rootGroup.rotation.y = yaw;
      }

      return {
        id: soldier.id,
        soldierId: soldier.id,
        moveVelocity: { x: vx, z: vz },
        moveSpeed: speed,
        forwardSpeed: forwardSpeed,
        rightSpeed: rightSpeed,
        isCrouching: isCrouching,
        isSliding: isSliding,
        isStrafing: isStrafing,
        isCrab: isStrafing,
        isWalking: isWalking,
        isRunning: isRunning,
        isSprinting: isSprinting,
        hasTarget: Boolean(agent.hasVisualTarget || agent.awareness >= AI_CONFIG.sensory.suspicionThreshold)
      };
    }

    /**
     * 驅動 27_enemy_upper_lower_ik 更新並疊加無破壞性的戰術細節姿態：
     * 1. 掩體左／右探頭傾身 (Peek Lean)
     * 2. 掩體盲射舉高壓槍 (Blindfire Over/Around Cover)
     * 3. 遭手榴彈／密集火力壓制時的戰術翻滾 (Combat Roll)
     * 4. 換彈縮身壓槍與小隊戰術手勢 (Hand Signals)
     */
    updateAndApplyTacticalPose(soldier, agent, dt, ikContext, ikSystem) {
      if (!soldier || !soldier.alive || !soldier.rootGroup) return;

      const ik = ikSystem || TacticalWarfare.EnemyUpperLowerIK || null;
      if (ik && typeof ik.updateSoldier === 'function') {
        ik.updateSoldier(soldier, dt, ikContext);
      }

      const ps = this._getPostState(soldier.id);
      const alpha = GeoMath.expAlpha(14.0, dt);

      // 1. 掩體探頭傾身計算（peekLean: -1 左探頭, 0 中立, +1 右探頭）
      const targetLeanRoll = -(agent.peekLean || 0.0) * 0.28;
      const targetLeanX = (agent.peekLean || 0.0) * 0.16;
      ps.leanRoll = GeoMath.lerp(ps.leanRoll, targetLeanRoll, alpha);
      ps.leanOffsetX = GeoMath.lerp(ps.leanOffsetX, targetLeanX, alpha);

      // 2. 盲射舉槍與換彈縮姿平滑
      const targetBlind = agent.isBlindfiring ? 1.0 : 0.0;
      const targetReload = agent.isReloading ? 1.0 : 0.0;
      ps.blindfireBlend = GeoMath.lerp(ps.blindfireBlend, targetBlind, alpha);
      ps.reloadBlend = GeoMath.lerp(ps.reloadBlend, targetReload, alpha);

      // 3. 戰術翻滾進度（0 -> 1 完整 360° 滾轉）
      let rollSpinX = 0.0;
      let rollSpinZ = 0.0;
      let rollDropY = 0.0;
      if (agent.rollTimer > 0.0 && agent.rollDuration > 0.01) {
        const p = GeoMath.clamp(1.0 - agent.rollTimer / agent.rollDuration, 0.0, 1.0);
        const sinArc = Math.sin(p * Math.PI);
        rollDropY = -0.34 * sinArc;
        const spin = p * TWO_PI;
        if (agent.rollStyle === 'side_left') {
          rollSpinZ = spin;
        } else if (agent.rollStyle === 'side_right') {
          rollSpinZ = -spin;
        } else {
          rollSpinX = -spin;
        }
      }

      // 4. 戰術手勢平滑（僅在非翻滾、非盲射時呈現）
      if (ps.gestureTimer > 0.0) {
        ps.gestureTimer = Math.max(0.0, ps.gestureTimer - dt);
      } else {
        ps.gestureType = GESTURE_TYPES.NONE;
      }
      const gestureActive = ps.gestureTimer > 0.0 && agent.rollTimer <= 0.0 && !agent.isBlindfiring;
      ps.gestureBlend = GeoMath.lerp(ps.gestureBlend, gestureActive ? 1.0 : 0.0, GeoMath.expAlpha(16.0, dt));

      // 疊加至 bodyPivot（建立在 27 當幀已解算完成的基準上，不會污染靜態 Rest Pose）
      const bodyPivot = soldier.bodyPivot || null;
      if (bodyPivot && bodyPivot.rotation && bodyPivot.position) {
        bodyPivot.rotation.z += ps.leanRoll + rollSpinZ;
        bodyPivot.rotation.x += rollSpinX + ps.reloadBlend * -0.14;
        bodyPivot.position.x += ps.leanOffsetX;
        bodyPivot.position.y += rollDropY;
      }

      // 疊加至 upperBodyPivot（盲射高抬／探頭對抗傾角／換彈護槍）
      const upperPivot = soldier.upperBodyPivot || soldier.torsoPivot || soldier.chestPivot || soldier.spinePivot || null;
      if (upperPivot && upperPivot.rotation) {
        upperPivot.rotation.z += ps.leanRoll * 0.45;
        upperPivot.rotation.x += ps.blindfireBlend * 0.24 - ps.reloadBlend * 0.18;
        upperPivot.rotation.y += ps.reloadBlend * 0.22;
      }

      // 疊加肢體手勢至左手臂（不破壞 27 首次記錄的 Rest Pose）
      if (ps.gestureBlend > 0.02) {
        const leftArm = soldier.leftArmPivot || soldier.leftArm || soldier.leftShoulder || null;
        if (leftArm && leftArm.rotation) {
          const tPhase = 1.0 - (ps.gestureTimer / Math.max(0.1, ps.gestureDuration));
          const wave = Math.sin(tPhase * Math.PI * 3.0);
          const b = ps.gestureBlend;

          if (ps.gestureType === GESTURE_TYPES.ADVANCE) {
            leftArm.rotation.x += (-1.35 + wave * 0.42) * b;
            leftArm.rotation.z += 0.28 * b;
          } else if (ps.gestureType === GESTURE_TYPES.FLANK) {
            leftArm.rotation.x += -1.05 * b;
            leftArm.rotation.y += (0.55 + wave * 0.45) * b;
            leftArm.rotation.z += 0.62 * b;
          } else if (ps.gestureType === GESTURE_TYPES.HALT) {
            leftArm.rotation.x += -2.15 * b;
            leftArm.rotation.z += 0.18 * b;
          } else if (ps.gestureType === GESTURE_TYPES.SUPPRESS) {
            leftArm.rotation.x += (-1.10 + wave * 0.24) * b;
            leftArm.rotation.z += 0.40 * b;
          } else if (ps.gestureType === GESTURE_TYPES.GRENADE) {
            // 投擲前高舉引信動作：清楚提示玩家「有敵人正在拉手榴彈！」
            leftArm.rotation.x += (-2.35 + tPhase * 1.65) * b;
            leftArm.rotation.z += 0.32 * b;
          } else if (ps.gestureType === GESTURE_TYPES.RELOAD) {
            leftArm.rotation.x += -0.65 * b;
            leftArm.rotation.y += 0.55 * b;
          }
        }
      }
    }

    notifyFireKick(soldierId, intensity) {
      const ik = TacticalWarfare.EnemyUpperLowerIK;
      if (ik && typeof ik.triggerEnemyFireKick === 'function') {
        ik.triggerEnemyFireKick(soldierId, intensity);
      }
    }

    notifyHitFlinch(soldierId, intensity, dirSign) {
      const ik = TacticalWarfare.EnemyUpperLowerIK;
      if (ik && typeof ik.triggerHitFlinch === 'function') {
        ik.triggerHitFlinch(soldierId, intensity, dirSign);
      }
    }
  }

  // ===========================================================================
  // 4. 多層級擬真感官系統與 LKP 路徑預判記憶引擎 (SensorySystem)
  // ===========================================================================
  class SensorySystem {
    constructor() {
      this._soundQueue = [];
      this._soundIdSeq = 1;
    }

    reset() {
      this._soundQueue = [];
    }

    /**
     * 註冊戰場聲學事件（槍聲、腳步、換彈、手榴彈彈跳、爆炸、子彈掠過）
     */
    emitSound(event) {
      if (!event || !event.position) return;
      const hearing = AI_CONFIG.sensory.hearing;
      const type = event.type || 'gunshot_unsuppressed';

      let defaultRadius = hearing.gunshotUnsuppressed;
      let alertness = 0.65;
      let isHostile = true;

      switch (type) {
        case 'gunshot_unsuppressed':
          defaultRadius = hearing.gunshotUnsuppressed;
          alertness = 0.85;
          break;
        case 'gunshot_suppressed':
          defaultRadius = hearing.gunshotSuppressed;
          alertness = 0.52;
          break;
        case 'explosion':
          defaultRadius = hearing.explosion;
          alertness = 0.95;
          break;
        case 'grenade_bounce':
          defaultRadius = hearing.grenadeBounce;
          alertness = 0.72;
          break;
        case 'footstep_sprint':
          defaultRadius = hearing.footstepSprint;
          alertness = 0.42;
          break;
        case 'footstep_walk':
          defaultRadius = hearing.footstepWalk;
          alertness = 0.24;
          break;
        case 'footstep_crouch':
          defaultRadius = hearing.footstepCrouch;
          alertness = 0.14;
          break;
        case 'reload':
          defaultRadius = hearing.reloadClick;
          alertness = 0.30;
          break;
        case 'bullet_whiz':
          defaultRadius = hearing.bulletWhizRadius;
          alertness = 0.80;
          break;
        default:
          break;
      }

      this._soundQueue.push({
        id: this._soundIdSeq++,
        type: type,
        x: event.position.x,
        y: typeof event.position.y === 'number' ? event.position.y : 1.0,
        z: event.position.z,
        radius: typeof event.radius === 'number' ? event.radius : defaultRadius,
        alertness: typeof event.alertness === 'number' ? event.alertness : alertness,
        sourceId: event.sourceId || 'player',
        isHostile: event.isHostile !== false && isHostile,
        ttl: 0.28
      });

      if (this._soundQueue.length > 48) {
        this._soundQueue.splice(0, this._soundQueue.length - 48);
      }
    }

    stepSounds(dt) {
      for (let i = this._soundQueue.length - 1; i >= 0; i--) {
        this._soundQueue[i].ttl -= dt;
        if (this._soundQueue[i].ttl <= 0.0) {
          this._soundQueue.splice(i, 1);
        }
      }
    }

    /**
     * 單兵視覺 + 聲學 + 最後已知位置 (LKP) 完整更新
     * envAdapter 提供：{ hasLineOfSight(from, to), getLightFactor(pos), isPointWalkable(x, z) }
     */
    updateAgentPerception(agent, targetInfo, dt, now, envAdapter) {
      const cfg = AI_CONFIG.sensory;
      const mem = agent.memory;

      // 閃光彈致盲期間完全喪失視覺偵測能力
      if (agent.flashBlindTimer > 0.0) {
        agent.flashBlindTimer = Math.max(0.0, agent.flashBlindTimer - dt);
        agent.hasVisualTarget = false;
        agent.visionZone = 'blinded';
        return;
      }

      let sawTarget = false;
      let visionZone = 'none';
      let visionGain = 0.0;

      if (targetInfo && targetInfo.alive && targetInfo.position) {
        const eyeY = agent.posture === 'crouch' ? AI_CONFIG.locomotion.eyeHeightCrouch : AI_CONFIG.locomotion.eyeHeightStand;
        const eyePos = {
          x: agent.position.x,
          y: agent.position.y + eyeY,
          z: agent.position.z
        };

        const targetStance = targetInfo.stance || (targetInfo.isCrouching ? 'crouching' : (targetInfo.isProne ? 'prone' : 'standing'));
        const targetEyeOffset = targetStance === 'prone' ? 0.35 : (targetStance === 'crouching' ? 1.02 : 1.48);
        const targetPos = {
          x: targetInfo.position.x,
          y: targetInfo.position.y + targetEyeOffset,
          z: targetInfo.position.z
        };

        const dx = targetPos.x - eyePos.x;
        const dy = targetPos.y - eyePos.y;
        const dz = targetPos.z - eyePos.z;
        const dist = Math.hypot(dx, dy, dz);
        const horizDist = Math.hypot(dx, dz);

        if (dist <= cfg.maxVisionRange) {
          // 1. 計算水平視野角與垂直俯仰角
          const fwd = GeoMath.yawToForwardXZ(agent.yaw);
          const dirXZ = GeoMath.normalizeXZ(dx, dz);
          const cosHoriz = GeoMath.clamp(fwd.x * dirXZ.x + fwd.z * dirXZ.z, -1.0, 1.0);
          const horizAngleDeg = Math.acos(cosHoriz) * RAD2DEG;
          const vertAngleDeg = Math.abs(Math.atan2(dy, Math.max(0.1, horizDist)) * RAD2DEG);

          const inFoveal = horizAngleDeg <= cfg.fovealHalfAngleDeg && vertAngleDeg <= cfg.verticalHalfAngleDeg;
          const inPeripheral = !inFoveal && horizAngleDeg <= cfg.peripheralHalfAngleDeg && vertAngleDeg <= cfg.verticalHalfAngleDeg;
          const inCloseRange = dist <= cfg.closeSixthSenseRange;

          if (inFoveal || inPeripheral || inCloseRange) {
            // 2. 多點射線遮擋檢查（先測胸口，若被低矮掩體擋住則補測頭部探頭暴露）
            const chestTarget = { x: targetPos.x, y: targetInfo.position.y + targetEyeOffset * 0.72, z: targetPos.z };
            const losChest = envAdapter.hasLineOfSight(eyePos, chestTarget);
            const losHead = losChest ? true : envAdapter.hasLineOfSight(eyePos, targetPos);

            if (losChest || losHead) {
              // 僅露出頭部視為掩體後探頭（可視度降低，模擬真實掩體優勢）
              const exposureMult = losChest ? 1.0 : cfg.stanceVisibility.peeking;
              const stanceMult = cfg.stanceVisibility[targetStance] || 1.0;

              // 光影能見度（暗處大幅降低遠距與餘光辨識度）
              const rawLight = typeof envAdapter.getLightFactor === 'function'
                ? envAdapter.getLightFactor(targetInfo.position)
                : 1.0;
              const lightMult = GeoMath.clamp(rawLight, cfg.minLightFactor, 1.25);

              // 目標移動顯眼度加成（靜止蹲暗處難發現，衝刺極易暴露）
              const tSpeed = targetInfo.velocity ? Math.hypot(targetInfo.velocity.x || 0, targetInfo.velocity.z || 0) : 0.0;
              const moveMult = 1.0 + GeoMath.clamp(tSpeed / 5.0, 0.0, 1.0) * cfg.movementVisibilityBoost;

              // 距離衰減（近距幾乎瞬間識別，遠距需要聚焦確認）
              const distNorm = GeoMath.clamp(dist / cfg.maxVisionRange, 0.0, 1.0);
              const distMult = 1.45 - distNorm * 0.92;

              // 若目標剛開火，槍口火光在暗處也極易暴露
              const muzzleFlashBoost = targetInfo.recentlyFired ? 1.85 : 1.0;

              if (inFoveal || inCloseRange) {
                visionZone = 'foveal';
                visionGain = cfg.fovealDetectRate * exposureMult * stanceMult * lightMult * moveMult * distMult * muzzleFlashBoost;
                if (inCloseRange) visionGain *= 2.4;
              } else {
                visionZone = 'peripheral';
                // 餘光對靜止目標較不敏感，對移動目標敏銳
                const periphMoveBias = 0.55 + GeoMath.clamp(tSpeed / 4.2, 0.0, 1.0) * 0.95;
                visionGain = cfg.peripheralDetectRate * exposureMult * stanceMult * lightMult * periphMoveBias * distMult * muzzleFlashBoost;
              }

              sawTarget = true;
            }
          }
        }
      }

      // 3. 更新視覺警戒度與 LKP 記憶
      agent.visionZone = visionZone;
      if (sawTarget) {
        agent.awareness = GeoMath.clamp(agent.awareness + visionGain * dt, 0.0, 1.0);

        // 餘光發現可疑動靜但尚未完全確認時，記錄可疑方位引導轉頭核實
        if (agent.awareness >= cfg.suspicionThreshold) {
          mem.investigatePos = {
            x: targetInfo.position.x,
            y: targetInfo.position.y,
            z: targetInfo.position.z
          };
          mem.investigateTime = now;
        }

        if (agent.awareness >= cfg.alertThreshold || (agent.alertLevel === 'combat' && visionZone === 'foveal')) {
          agent.hasVisualTarget = true;
          agent.alertLevel = 'combat';
          this._recordDirectSighting(agent, targetInfo, now, envAdapter);
        } else {
          agent.hasVisualTarget = false;
          if (agent.awareness >= cfg.suspicionThreshold && agent.alertLevel === 'unaware') {
            agent.alertLevel = 'suspicious';
          }
        }
      } else {
        // 失去視線的瞬間：記錄「脫離視線時間點」並計算玩家逃離預判路徑（絕不失憶！）
        if (agent.hasVisualTarget) {
          agent.hasVisualTarget = false;
          mem.lostSightTime = now;
          mem.searchWaypoints = this.buildPredictedSearchRoute(mem, envAdapter);
          mem.searchWaypointIndex = 0;
        }

        // 警戒度緩慢衰減（進入交戰後不會秒退回巡邏）
        const decayScale = agent.alertLevel === 'combat' ? 0.35 : 1.0;
        agent.awareness = Math.max(0.0, agent.awareness - cfg.awarenessDecayRate * decayScale * dt);
      }

      // 4. 處理聲學感知事件
      this._processAcousticsForAgent(agent, now);

      // 5. 檢查 LKP 置信度衰減
      if (mem.hasLKP) {
        const elapsed = now - mem.lkpTimestamp;
        mem.lkpConfidence = GeoMath.clamp(1.0 - elapsed / cfg.memory.lkpValidDuration, 0.0, 1.0);
        if (elapsed > cfg.memory.lkpValidDuration && !agent.hasVisualTarget) {
          mem.hasLKP = false;
          if (agent.alertLevel === 'combat') {
            agent.alertLevel = 'suspicious';
          }
        }
      }
    }

    _recordDirectSighting(agent, targetInfo, now, envAdapter) {
      const mem = agent.memory;
      const prevPos = mem.lastKnownPos ? { x: mem.lastKnownPos.x, z: mem.lastKnownPos.z } : null;
      const prevTime = mem.lkpTimestamp || now;

      mem.hasLKP = true;
      mem.lkpTimestamp = now;
      mem.lkpConfidence = 1.0;
      mem.lastKnownPos = {
        x: targetInfo.position.x,
        y: targetInfo.position.y,
        z: targetInfo.position.z
      };

      // 優先使用目標實時速度；若未提供則用差分估算
      if (targetInfo.velocity && (Math.abs(targetInfo.velocity.x) > 0.05 || Math.abs(targetInfo.velocity.z) > 0.05)) {
        mem.lastKnownVel = { x: targetInfo.velocity.x, z: targetInfo.velocity.z };
      } else if (prevPos && (now - prevTime) > 0.02 && (now - prevTime) < 0.8) {
        const invDt = 1.0 / (now - prevTime);
        mem.lastKnownVel = {
          x: GeoMath.clamp((targetInfo.position.x - prevPos.x) * invDt, -7.0, 7.0),
          z: GeoMath.clamp((targetInfo.position.z - prevPos.z) * invDt, -7.0, 7.0)
        };
      }

      // 追蹤目標是否固守同一個掩體死角（供小隊判斷何時投擲手榴彈／閃光彈）
      if (!mem.campAnchorPos) {
        mem.campAnchorPos = { x: targetInfo.position.x, z: targetInfo.position.z };
        mem.campDuration = 0.0;
      } else {
        const drift = GeoMath.distXZ(mem.campAnchorPos.x, mem.campAnchorPos.z, targetInfo.position.x, targetInfo.position.z);
        if (drift > 2.8) {
          mem.campAnchorPos = { x: targetInfo.position.x, z: targetInfo.position.z };
          mem.campDuration = 0.0;
        }
      }

      // 若環境提供，記錄目標最近開火點
      mem.investigatePos = null;
      if (envAdapter && mem.searchWaypoints && mem.searchWaypoints.length > 0) {
        mem.searchWaypoints = [];
        mem.searchWaypointIndex = 0;
      }
    }

    _processAcousticsForAgent(agent, now) {
      const hearing = AI_CONFIG.sensory.hearing;
      const mem = agent.memory;

      for (let i = 0; i < this._soundQueue.length; i++) {
        const s = this._soundQueue[i];
        if (!s.isHostile) continue;
        if (agent._heardSoundIds.has(s.id)) continue;

        const dist = GeoMath.distXZ(agent.position.x, agent.position.z, s.x, s.z);
        if (dist > s.radius) continue;

        agent._heardSoundIds.add(s.id);
        if (agent._heardSoundIds.size > 64) {
          agent._heardSoundIds.clear();
          agent._heardSoundIds.add(s.id);
        }

        const falloff = GeoMath.clamp(1.0 - (dist / Math.max(1.0, s.radius)) * 0.72, 0.22, 1.0);
        const gain = s.alertness * falloff;

        // 距離越遠，聽覺定位帶入越大的合理誤差，避免「聽一聲腳步就透視穿牆鎖頭」
        const errRadius = GeoMath.lerp(
          hearing.baseDirectionErrorMeters,
          hearing.maxDirectionErrorMeters,
          GeoMath.clamp(dist / 45.0, 0.0, 1.0)
        ) * (s.type === 'gunshot_unsuppressed' ? 0.65 : 1.0);
        const errAngle = Math.random() * TWO_PI;
        const estPos = {
          x: s.x + Math.cos(errAngle) * errRadius * Math.random(),
          y: s.y,
          z: s.z + Math.sin(errAngle) * errRadius * Math.random()
        };

        // 子彈近距呼嘯：立即增加壓制值並觸發警覺還擊
        if (s.type === 'bullet_whiz') {
          agent.suppression = GeoMath.clamp(agent.suppression + AI_CONFIG.combat.suppressionNearMissSpike, 0.0, 1.0);
          agent.awareness = Math.max(agent.awareness, 0.85);
          if (agent.alertLevel !== 'combat') agent.alertLevel = 'combat';
        } else {
          agent.awareness = GeoMath.clamp(agent.awareness + gain, 0.0, 1.0);
        }

        // 未直視目標時，以聽覺推估位置更新警戒點或模糊 LKP
        if (!agent.hasVisualTarget) {
          mem.investigatePos = estPos;
          mem.investigateTime = now;

          if (s.type === 'gunshot_unsuppressed' || s.type === 'explosion' || agent.awareness >= AI_CONFIG.sensory.alertThreshold) {
            if (!mem.hasLKP || (now - mem.lkpTimestamp) > 1.2) {
              mem.hasLKP = true;
              mem.lastKnownPos = estPos;
              mem.lkpTimestamp = now;
              mem.lkpConfidence = Math.max(mem.lkpConfidence || 0.0, 0.72);
            }
            if (agent.alertLevel === 'unaware') {
              agent.alertLevel = 'suspicious';
            }
            if (s.type === 'gunshot_unsuppressed' && dist < 34.0) {
              agent.alertLevel = 'combat';
            }
          } else if (agent.awareness >= AI_CONFIG.sensory.suspicionThreshold && agent.alertLevel === 'unaware') {
            agent.alertLevel = 'suspicious';
          }
        }
      }
    }

    /**
     * 當目標脫離視線時，基於最後已知位置 (LKP) 與最後移動速度向量推演搜索路徑：
     * 1. 先切向 LKP 附近具備觀察視野的切角點
     * 2. 沿玩家逃離方向外推預判點
     * 3. 補掃左右兩側可能的繞後轉角
     */
    buildPredictedSearchRoute(mem, envAdapter) {
      if (!mem || !mem.lastKnownPos) return [];
      const cfg = AI_CONFIG.sensory.memory;
      const lkp = mem.lastKnownPos;
      const vx = mem.lastKnownVel ? mem.lastKnownVel.x : 0.0;
      const vz = mem.lastKnownVel ? mem.lastKnownVel.z : 0.0;
      const vSpeed = Math.hypot(vx, vz);

      const route = [];
      const pushIfValid = (x, z, tag) => {
        if (!envAdapter || typeof envAdapter.isPointWalkable !== 'function' || envAdapter.isPointWalkable(x, z)) {
          route.push({ x: x, y: lkp.y || 0.0, z: z, tag: tag });
        }
      };

      // 航點 1：LKP 本身
      pushIfValid(lkp.x, lkp.z, 'lkp');

      // 航點 2：沿目標最後速度向量外推預判逃逸位置
      if (vSpeed > 0.45) {
        const dir = GeoMath.normalizeXZ(vx, vz);
        const projDist = GeoMath.clamp(vSpeed * cfg.predictionHorizonSec, 2.5, cfg.maxPredictionDist);
        pushIfValid(lkp.x + dir.x * projDist, lkp.z + dir.z * projDist, 'predicted_escape');

        // 航點 3 & 4：逃離方向左右 55° 側翼排查（預防玩家轉角反伏擊）
        const perpX = -dir.z;
        const perpZ = dir.x;
        const sideSign = Math.random() < 0.5 ? 1.0 : -1.0;
        pushIfValid(
          lkp.x + dir.x * (projDist * 0.65) + perpX * (3.6 * sideSign),
          lkp.z + dir.z * (projDist * 0.65) + perpZ * (3.6 * sideSign),
          'predicted_corner_a'
        );
        pushIfValid(
          lkp.x + dir.x * (projDist * 0.45) - perpX * (3.4 * sideSign),
          lkp.z + dir.z * (projDist * 0.45) - perpZ * (3.4 * sideSign),
          'predicted_corner_b'
        );
      } else {
        // 目標原地消失（躲進掩體或繞柱）：生成弧形包抄清角點
        const baseAng = Math.random() * TWO_PI;
        for (let k = 0; k < 3; k++) {
          const ang = baseAng + k * (TWO_PI / 3.0);
          const rad = 3.8 + k * 1.4;
          pushIfValid(lkp.x + Math.cos(ang) * rad, lkp.z + Math.sin(ang) * rad, 'sweep_ring');
        }
      }

      return route;
    }

    /**
     * 接收小隊無線電共享情報（帶有擬真延遲與較低初始置信度）
     */
    receiveRadioIntel(agent, pos, vel, now) {
      if (!pos) return;
      const mem = agent.memory;
      if (agent.hasVisualTarget) return;

      if (!mem.hasLKP || (now - mem.lkpTimestamp) > 0.65) {
        mem.hasLKP = true;
        mem.lastKnownPos = { x: pos.x, y: pos.y || 0.0, z: pos.z };
        if (vel) mem.lastKnownVel = { x: vel.x || 0.0, z: vel.z || 0.0 };
        mem.lkpTimestamp = now;
        mem.lkpConfidence = Math.max(mem.lkpConfidence || 0.0, 0.78);
      }
      agent.awareness = Math.max(agent.awareness, 0.88);
      agent.alertLevel = 'combat';
    }
  }

  // ===========================================================================
  // 5. 動態空間掩體評估引擎 (DynamicCoverEvaluator)
  //    核心驗證：縮回可遮蔽視線 + 左／右／起身具備清晰射擊射線 + 符合武器理想射程
  // ===========================================================================
  class DynamicCoverEvaluator {
    constructor() {
      this._reservations = new Map(); // agentId -> { x, z, peekSide, expiresAt }
    }

    reset() {
      this._reservations.clear();
    }

    releaseReservation(agentId) {
      this._reservations.delete(agentId);
    }

    reserveCover(agentId, coverSpot, now) {
      if (!agentId || !coverSpot) return;
      this._reservations.set(agentId, {
        x: coverSpot.x,
        z: coverSpot.z,
        peekSide: coverSpot.peekSide,
        expiresAt: now + 8.0
      });
    }

    _isOccupiedByOther(agentId, x, z, now) {
      const minSep = AI_CONFIG.cover.minDistanceBetweenAllies;
      for (const [ownerId, rec] of this._reservations.entries()) {
        if (ownerId === agentId) continue;
        if (rec.expiresAt < now) continue;
        if (GeoMath.distXZ(x, z, rec.x, rec.z) < minSep) {
          return true;
        }
      }
      return false;
    }

    /**
     * 檢查單一掩體點對當前威脅是否仍然有效（是否被側翼包抄或被手榴彈逼退）
     */
    isCoverStillValid(coverSpot, threatPos, grenades, envAdapter) {
      if (!coverSpot || !threatPos) return false;

      // 1. 檢查是否落入手榴彈威脅半徑
      if (Array.isArray(grenades)) {
        for (let i = 0; i < grenades.length; i++) {
          const g = grenades[i];
          if (!g || !g.position) continue;
          if (GeoMath.distXZ(coverSpot.x, coverSpot.z, g.position.x, g.position.z) < AI_CONFIG.cover.grenadeAvoidRadius) {
            return false;
          }
        }
      }

      // 2. 檢查蹲伏縮回時是否依然阻擋玩家視線
      const threatEye = {
        x: threatPos.x,
        y: (threatPos.y || 0.0) + AI_CONFIG.locomotion.eyeHeightStand,
        z: threatPos.z
      };
      const crouchPoint = {
        x: coverSpot.x,
        y: (coverSpot.y || 0.0) + AI_CONFIG.locomotion.eyeHeightCrouch,
        z: coverSpot.z
      };
      const exposedWhileCrouched = envAdapter.hasLineOfSight(threatEye, crouchPoint);
      if (exposedWhileCrouched) return false;

      // 3. 檢查掩體保護法線是否遭玩家大幅側翼繞過
      if (typeof coverSpot.coverNormalX === 'number' && typeof coverSpot.coverNormalZ === 'number') {
        const toThreat = GeoMath.normalizeXZ(threatPos.x - coverSpot.x, threatPos.z - coverSpot.z);
        const dot = coverSpot.coverNormalX * toThreat.x + coverSpot.coverNormalZ * toThreat.z;
        const cosLimit = Math.cos(AI_CONFIG.cover.flankedAngleThresholdDeg * DEG2RAD);
        if (dot < cosLimit) return false;
      }

      return true;
    }

    /**
     * 為單兵動態評估最佳掩體：
     * 綜合武器射程、角色定位（壓制組／包抄組／一般）、雙重 LOS（縮回遮蔽 + 探頭可射擊）與避雷安全
     */
    findBestCover(agent, threatPos, options, envAdapter, grenades, now) {
      if (!agent || !threatPos || !envAdapter) return null;

      const opts = options || {};
      const cfg = AI_CONFIG.cover;
      const weapon = agent.weaponProfile || AI_CONFIG.weapons.assault_rifle;
      const preferFlankSide = typeof opts.flankSide === 'number' ? opts.flankSide : 0; // -1 左翼, +1 右翼, 0 不限
      const preferredAnchor = opts.anchorPos || agent.position;

      const threatEye = {
        x: threatPos.x,
        y: (threatPos.y || 0.0) + AI_CONFIG.locomotion.eyeHeightStand,
        z: threatPos.z
      };

      const candidates = [];

      // 來源 A：地圖內建的掩體點／障礙物邊角（若環境介面有提供）
      if (typeof envAdapter.getStaticCoverCandidates === 'function') {
        const statics = envAdapter.getStaticCoverCandidates(preferredAnchor, cfg.searchRadius);
        if (Array.isArray(statics)) {
          for (let i = 0; i < statics.length; i++) {
            const c = statics[i];
            if (c && typeof c.x === 'number' && typeof c.z === 'number') {
              candidates.push({ x: c.x, y: c.y || 0.0, z: c.z, height: c.height || 1.3 });
            }
          }
        }
      }

      // 來源 B：動態環形空間採樣（在無預烘焙掩體節點的地圖一樣能精準找牆角與箱後掩體）
      const toThreat = GeoMath.normalizeXZ(threatPos.x - preferredAnchor.x, threatPos.z - preferredAnchor.z);
      const baseAngle = Math.atan2(toThreat.z, toThreat.x);
      for (let rIdx = 0; rIdx < cfg.sampleRings.length; rIdx++) {
        const radius = cfg.sampleRings[rIdx];
        const count = cfg.anglesPerRing;
        for (let aIdx = 0; aIdx < count; aIdx++) {
          const ang = baseAngle + (aIdx / count) * TWO_PI + (rIdx * 0.27);
          const sx = preferredAnchor.x + Math.cos(ang) * radius;
          const sz = preferredAnchor.z + Math.sin(ang) * radius;
          if (typeof envAdapter.isPointWalkable === 'function' && !envAdapter.isPointWalkable(sx, sz)) {
            continue;
          }
          const sy = typeof envAdapter.getGroundHeight === 'function' ? envAdapter.getGroundHeight(sx, sz) : (agent.position.y || 0.0);
          candidates.push({ x: sx, y: sy, z: sz, height: 1.25 });
        }
      }

      let bestSpot = null;
      let bestScore = -1e9;

      // 計算玩家面向側翼基底向量（供包抄組加分）
      const flankRightX = -toThreat.z;
      const flankRightZ = toThreat.x;

      for (let i = 0; i < candidates.length; i++) {
        const pt = candidates[i];
        if (this._isOccupiedByOther(agent.id, pt.x, pt.z, now)) continue;

        // 排除手榴彈威脅區
        let nearGrenade = false;
        if (Array.isArray(grenades)) {
          for (let gIdx = 0; gIdx < grenades.length; gIdx++) {
            const g = grenades[gIdx];
            if (g && g.position && GeoMath.distXZ(pt.x, pt.z, g.position.x, g.position.z) < cfg.grenadeAvoidRadius) {
              nearGrenade = true;
              break;
            }
          }
        }
        if (nearGrenade) continue;

        const distToThreat = GeoMath.distXZ(pt.x, pt.z, threatPos.x, threatPos.z);
        if (distToThreat < Math.max(3.2, weapon.minRange * 0.65) || distToThreat > weapon.maxRange * 1.12) {
          continue;
        }

        // === 核心檢測 1：蹲姿縮回時必須能阻擋玩家視線 ===
        const crouchEye = { x: pt.x, y: pt.y + AI_CONFIG.locomotion.eyeHeightCrouch, z: pt.z };
        if (envAdapter.hasLineOfSight(threatEye, crouchEye)) {
          continue; // 沒有遮蔽，直接淘汰
        }

        // 檢測站姿是否也被擋住（判定為高掩體 vs 低矮胸牆）
        const standEye = { x: pt.x, y: pt.y + AI_CONFIG.locomotion.eyeHeightStand, z: pt.z };
        const isHighCover = !envAdapter.hasLineOfSight(threatEye, standEye);

        // === 核心檢測 2：評估探頭射擊角度（左探頭 / 右探頭 / 低牆起身） ===
        const dirToThreat = GeoMath.normalizeXZ(threatPos.x - pt.x, threatPos.z - pt.z);
        const rightX = -dirToThreat.z;
        const rightZ = dirToThreat.x;

        let peekSide = 'none';
        let peekPos = null;
        let canShoot = false;

        // 2a. 低牆可直接起身越頂射擊
        if (!isHighCover) {
          peekSide = 'top';
          peekPos = { x: pt.x, y: pt.y, z: pt.z };
          canShoot = true;
        } else {
          // 2b. 測試右探頭與左探頭射線及可行走空間
          const rX = pt.x + rightX * cfg.peekLateralOffset;
          const rZ = pt.z + rightZ * cfg.peekLateralOffset;
          const lX = pt.x - rightX * cfg.peekLateralOffset;
          const lZ = pt.z - rightZ * cfg.peekLateralOffset;

          const rightWalkable = !envAdapter.isPointWalkable || envAdapter.isPointWalkable(rX, rZ);
          const leftWalkable = !envAdapter.isPointWalkable || envAdapter.isPointWalkable(lX, lZ);

          const rightMuzzle = { x: rX, y: pt.y + AI_CONFIG.locomotion.muzzleHeightStand, z: rZ };
          const leftMuzzle = { x: lX, y: pt.y + AI_CONFIG.locomotion.muzzleHeightStand, z: lZ };

          const rightClear = rightWalkable && envAdapter.hasLineOfSight(rightMuzzle, threatEye);
          const leftClear = leftWalkable && envAdapter.hasLineOfSight(leftMuzzle, threatEye);

          if (rightClear && leftClear) {
            peekSide = Math.random() < 0.5 ? 'right' : 'left';
            peekPos = peekSide === 'right' ? { x: rX, y: pt.y, z: rZ } : { x: lX, y: pt.y, z: lZ };
            canShoot = true;
          } else if (rightClear) {
            peekSide = 'right';
            peekPos = { x: rX, y: pt.y, z: rZ };
            canShoot = true;
          } else if (leftClear) {
            peekSide = 'left';
            peekPos = { x: lX, y: pt.y, z: lZ };
            canShoot = true;
          }
        }

        // 若要求戰鬥掩體但完全沒有射擊角度（純死角躲藏），大幅扣分（僅在殘血換彈撤退時考慮）
        if (!canShoot && !opts.allowHideOnly) {
          continue;
        }

        // === 多因子效用評分 ===
        let score = 0.0;

        // 1. 武器理想射程契合度
        const rangeDiff = Math.abs(distToThreat - weapon.optimalRange);
        score += 36.0 - GeoMath.clamp(rangeDiff * 1.45, 0.0, 34.0);

        // 2. 具備優良射擊探頭角度加分
        if (canShoot) {
          score += isHighCover ? 26.0 : 20.0; // 高掩體側身探頭暴露面積最小，優於低矮胸牆
        }

        // 3. 移動距離成本（優先就近搶佔掩體，減少暴露在開闊地時間）
        const travelDist = GeoMath.distXZ(agent.position.x, agent.position.z, pt.x, pt.z);
        score -= travelDist * 1.15;

        // 4. 避免穿過玩家正前方開闊火力線
        const lineExposure = GeoMath.pointToSegmentDistXZ(
          threatPos.x, threatPos.z,
          agent.position.x, agent.position.z,
          pt.x, pt.z
        );
        if (lineExposure < 4.5 && travelDist > 4.0) {
          score -= 18.0;
        }

        // 5. 包抄組側翼角度加權
        if (preferFlankSide !== 0) {
          const relX = pt.x - threatPos.x;
          const relZ = pt.z - threatPos.z;
          const sideProj = relX * flankRightX + relZ * flankRightZ;
          if (sideProj * preferFlankSide > 0) {
            score += GeoMath.clamp(Math.abs(sideProj) * 1.65, 0.0, 24.0);
          } else {
            score -= 12.0;
          }
        }

        // 6. 輕微隨機抖動避免多兵種路線僵硬重疊
        score += Math.random() * 2.5;

        if (score > bestScore) {
          bestScore = score;
          bestSpot = {
            x: pt.x,
            y: pt.y,
            z: pt.z,
            isHighCover: isHighCover,
            canShoot: canShoot,
            peekSide: peekSide,
            peekPos: peekPos || { x: pt.x, y: pt.y, z: pt.z },
            coverNormalX: dirToThreat.x,
            coverNormalZ: dirToThreat.z,
            score: score
          };
        }
      }

      if (bestSpot) {
        this.reserveCover(agent.id, bestSpot, now);
      }
      return bestSpot;
    }
  }

  // ===========================================================================
  // 6. 戰術無線電語音與肢體手勢系統 (TacticalCommsSystem)
  //    讓整場戰鬥具備真實且公平的戰術博弈情報（玩家可聽聲辨位與看手勢反制）
  // ===========================================================================
  const RADIO_CALLOUTS = Object.freeze({
    CONTACT: {
      priority: 9,
      gesture: GESTURE_TYPES.HALT,
      lines: [
        '接觸敵軍！前方發現目標！',
        '目視確認目標，準備接戰！',
        '發現敵方火力點，進入掩體！'
      ]
    },
    SUPPRESSING: {
      priority: 6,
      gesture: GESTURE_TYPES.SUPPRESS,
      lines: [
        '火力壓制中！壓住他別讓他探頭！',
        '我來牽制火力，包抄組快動！',
        '持續壓制目標掩體，掩護側翼推進！'
      ]
    },
    FLANKING: {
      priority: 7,
      gesture: GESTURE_TYPES.FLANK,
      lines: [
        '收到，我從右側繞過去包抄！',
        '正在迂迴側翼，保持正面火力！',
        '包抄組出發，切斷他的退路！'
      ]
    },
    THROW_FRAG: {
      priority: 10,
      gesture: GESTURE_TYPES.GRENADE,
      lines: [
        '破片手榴彈出膛！逼他離開死角！',
        '投擲手榴彈！注意破片！',
        '送他一顆手雷，準備收割！'
      ]
    },
    THROW_FLASH: {
      priority: 10,
      gesture: GESTURE_TYPES.GRENADE,
      lines: [
        '閃光彈！準備強攻突入！',
        '投擲震撼彈，壓制他視野！',
        '閃光出膛！突擊組跟進！'
      ]
    },
    GRENADE_INCOMING: {
      priority: 10,
      gesture: GESTURE_TYPES.HALT,
      lines: [
        '手榴彈！快散開轉移！',
        '有雷！翻滾規避！',
        '危險！離開那個掩體！'
      ]
    },
    RELOADING: {
      priority: 5,
      gesture: GESTURE_TYPES.RELOAD,
      lines: [
        '彈匣見底，掩護我換彈！',
        '正在更換彈匣，幫我頂住！'
      ]
    },
    LOST_VISUAL: {
      priority: 6,
      gesture: GESTURE_TYPES.ADVANCE,
      lines: [
        '目標脫離視線！往最後已知位置壓進搜索！',
        '他轉移了，按預判路線推進排查！',
        '失去目視，交叉掩護向前清角！'
      ]
    },
    SUPPRESSED_PINNED: {
      priority: 7,
      gesture: GESTURE_TYPES.NONE,
      lines: [
        '火力太猛，我被壓制住了！',
        '敵方火力集中，正在盲射還擊並轉移！'
      ]
    },
    ALLY_DOWN: {
      priority: 8,
      gesture: GESTURE_TYPES.HALT,
      lines: [
        '有隊友倒下！重整隊形，小心側翼！',
        '減員！火力組加強壓制！'
      ]
    }
  });

  class TacticalCommsSystem {
    constructor(ikAdapter) {
      this._ikAdapter = ikAdapter;
      this._lastGlobalTime = -99.0;
      this._lastGlobalPriority = 0;
      this._unitLastTime = new Map();
    }

    reset() {
      this._lastGlobalTime = -99.0;
      this._lastGlobalPriority = 0;
      this._unitLastTime.clear();
    }

    /**
     * 觸發無線電語音回報 + 對應戰術肢體手勢
     */
    callout(agent, code, now, extraPayload) {
      if (!agent || !code) return false;
      const spec = RADIO_CALLOUTS[code];
      if (!spec) return false;

      // 即使語音在冷卻，高價值戰術肢體手勢仍照常做出（視覺情報不中斷）
      if (spec.gesture && spec.gesture !== GESTURE_TYPES.NONE && this._ikAdapter) {
        this._ikAdapter.triggerGesture(agent.id, spec.gesture, AI_CONFIG.squad.gestureDuration);
      }

      const unitPrev = this._unitLastTime.get(agent.id) || -99.0;
      const urgent = spec.priority >= 9;

      if (!urgent && (now - unitPrev) < AI_CONFIG.squad.radioUnitCooldown) {
        return false;
      }
      if ((now - this._lastGlobalTime) < AI_CONFIG.squad.radioGlobalCooldown) {
        if (spec.priority <= this._lastGlobalPriority) {
          return false;
        }
      }

      this._lastGlobalTime = now;
      this._lastGlobalPriority = spec.priority;
      this._unitLastTime.set(agent.id, now);

      const line = spec.lines[GeoMath.randInt(0, spec.lines.length - 1)];
      const payload = Object.assign({
        enemyId: agent.id,
        squadId: agent.squadId,
        role: agent.squadRole,
        code: code,
        text: line,
        gesture: spec.gesture,
        position: { x: agent.position.x, y: agent.position.y, z: agent.position.z },
        timestamp: now
      }, extraPayload || {});

      // 透過 EventBus 廣播（供遊戲 HUD 字幕、空間無線電語音或 WebAudio 蜂鳴器接收）
      if (EventBus && typeof EventBus.emit === 'function') {
        EventBus.emit(Events.ENEMY_RADIO_CALLOUT || 'ENEMY_RADIO_CALLOUT', payload);
      }

      // 若系統掛載了語音／音效管理器，嘗試播放無線電靜噪提示
      const audio = TacticalWarfare.AudioManager || TacticalWarfare.SoundSystem || null;
      if (audio) {
        if (typeof audio.playEnemyRadio === 'function') {
          audio.playEnemyRadio(payload);
        } else if (typeof audio.playSpatialSFX === 'function') {
          audio.playSpatialSFX('radio_chirp', payload.position, 0.45);
        }
      }

      return true;
    }
  }

  // ===========================================================================
  // 7. 小隊戰術協同指揮官 (SquadTacticalDirector)
  //    核心職責：無線電情報延遲共享、自動編組「火力壓制組 / 包抄組 / 投擲手 / 搜索組」
  // ===========================================================================
  const SQUAD_ROLES = Object.freeze({
    SUPPRESSOR: 'suppressor',   // 火力壓制組：持續點射與壓制射擊牽制玩家
    FLANKER: 'flanker',         // 包抄組：沿左右側翼安全弧線迂迴夾擊
    ASSAULTER: 'assaulter',     // 突擊搜索組：推進最後已知位置、配合閃光彈強攻
    GRENADIER: 'grenadier'      // 投擲手（動態兼任）：對固守掩體死角的玩家投擲手雷／閃光彈
  });

  class SquadTacticalDirector {
    constructor(sensorySystem, commsSystem) {
      this._sensory = sensorySystem;
      this._comms = commsSystem;
      this._squads = new Map(); // squadId -> squadState
      this._pendingRadioIntel = [];
    }

    reset() {
      this._squads.clear();
      this._pendingRadioIntel = [];
    }

    ensureSquad(squadId) {
      const id = squadId || 'alpha';
      let sq = this._squads.get(id);
      if (!sq) {
        sq = {
          id: id,
          members: [],
          lastRoleAssignTime: -99.0,
          lastSquadGrenadeTime: -99.0,
          sharedLKP: null,
          sharedVel: { x: 0, z: 0 },
          sharedLKPTime: -99.0,
          preferredFlankSign: Math.random() < 0.5 ? 1 : -1,
          inCombat: false
        };
        this._squads.set(id, sq);
      }
      return sq;
    }

    /**
     * 排程無線電情報廣播（附帶真實通訊延遲，讓小隊如受訓部隊般透過無線電同步目標位置）
     */
    scheduleIntelBroadcast(senderAgent, pos, vel, now) {
      if (!senderAgent || !pos) return;
      const delay = GeoMath.randRange(
        AI_CONFIG.sensory.memory.radioShareDelayMin,
        AI_CONFIG.sensory.memory.radioShareDelayMax
      );
      this._pendingRadioIntel.push({
        squadId: senderAgent.squadId || 'alpha',
        senderId: senderAgent.id,
        pos: { x: pos.x, y: pos.y || 0.0, z: pos.z },
        vel: vel ? { x: vel.x || 0.0, z: vel.z || 0.0 } : { x: 0, z: 0 },
        deliverAt: now + delay
      });
    }

    /**
     * 每幀執行小隊戰術協同：
     * 1. 派送到達的無線電情報
     * 2. 動態編配「火力壓制組」與「包抄組」
     * 3. 監控玩家是否龜守死角並指派投擲破片手榴彈或閃光彈
     */
    updateSquads(agentsList, targetInfo, now, envAdapter) {
      // 重建各小隊存活成員表
      for (const sq of this._squads.values()) {
        sq.members.length = 0;
      }

      for (let i = 0; i < agentsList.length; i++) {
        const ag = agentsList[i];
        if (!ag || !ag.alive) continue;
        const sq = this.ensureSquad(ag.squadId);
        sq.members.push(ag);
      }

      // 1. 派送延遲無線電情報
      for (let i = this._pendingRadioIntel.length - 1; i >= 0; i--) {
        const msg = this._pendingRadioIntel[i];
        if (now < msg.deliverAt) continue;
        this._pendingRadioIntel.splice(i, 1);

        const sq = this._squads.get(msg.squadId);
        if (!sq) continue;
        sq.sharedLKP = msg.pos;
        sq.sharedVel = msg.vel;
        sq.sharedLKPTime = now;
        sq.inCombat = true;

        for (let m = 0; m < sq.members.length; m++) {
          const mate = sq.members[m];
          if (mate.id === msg.senderId) continue;
          this._sensory.receiveRadioIntel(mate, msg.pos, msg.vel, now);
        }
      }

      // 2. 逐小隊分配戰術角色與投擲物協同指令
      for (const sq of this._squads.values()) {
        if (sq.members.length === 0) continue;

        let anyCombat = false;
        let freshestLKP = sq.sharedLKP;
        let freshestTime = sq.sharedLKPTime;
        let maxCampDuration = 0.0;

        for (let i = 0; i < sq.members.length; i++) {
          const ag = sq.members[i];
          if (ag.alertLevel === 'combat') anyCombat = true;
          if (ag.memory.hasLKP && ag.memory.lkpTimestamp > freshestTime) {
            freshestTime = ag.memory.lkpTimestamp;
            freshestLKP = ag.memory.lastKnownPos;
            sq.sharedVel = ag.memory.lastKnownVel || { x: 0, z: 0 };
          }
          if (ag.memory.campDuration > maxCampDuration) {
            maxCampDuration = ag.memory.campDuration;
          }
        }

        sq.inCombat = anyCombat;
        sq.sharedLKP = freshestLKP;
        sq.sharedLKPTime = freshestTime;

        if (!anyCombat || !freshestLKP) continue;

        // 定期重新平衡「火力壓制組」與「側翼包抄組」
        if ((now - sq.lastRoleAssignTime) >= AI_CONFIG.squad.roleReassignInterval) {
          sq.lastRoleAssignTime = now;
          this._assignTacticalRoles(sq, freshestLKP, targetInfo, now, envAdapter);
        }

        // 檢查是否需要指派投擲手丟出手榴彈／閃光彈逼迫死角玩家移位
        this._evaluateSquadOrdnanceOrder(sq, freshestLKP, maxCampDuration, targetInfo, now, envAdapter);
      }
    }

    _assignTacticalRoles(sq, lkp, targetInfo, now, envAdapter) {
      const members = sq.members.slice();
      const count = members.length;

      // 單兵存活時：依武器特性與血量自主切換壓制／突擊
      if (count === 1) {
        const solo = members[0];
        solo.squadRole = solo.hasVisualTarget ? SQUAD_ROLES.SUPPRESSOR : SQUAD_ROLES.ASSAULTER;
        solo.flankSide = 0;
        return;
      }

      // 依武器射程與是否已有良好射線排序：機槍/步槍/射手優先擔任火力壓制組，衝鋒槍/散彈槍優先擔任包抄組
      const scoredForSuppress = members.map((ag) => {
        const w = ag.weaponProfile || AI_CONFIG.weapons.assault_rifle;
        const dist = GeoMath.distXZ(ag.position.x, ag.position.z, lkp.x, lkp.z);
        let s = 0.0;
        if (w.name === 'LMG') s += 38.0;
        else if (w.name === 'DMR') s += 26.0;
        else if (w.name === 'AssaultRifle') s += 16.0;
        else if (w.name === 'SMG' || w.name === 'Shotgun') s -= 18.0;

        if (ag.hasVisualTarget) s += 18.0;
        if (ag.currentCover && ag.currentCover.canShoot) s += 14.0;
        if (dist >= w.minRange && dist <= w.maxRange) s += 10.0;
        if (ag.suppression > 0.65) s -= 12.0; // 正被重壓的人改以穩守/轉移為主
        return { agent: ag, score: s };
      }).sort((a, b) => b.score - a.score);

      const suppressorCount = Math.max(1, Math.round(count * AI_CONFIG.squad.suppressorRatio));
      const flankerCount = Math.max(1, Math.min(count - suppressorCount, Math.round(count * AI_CONFIG.squad.flankerRatio)));

      // 交替安排左右包抄方向形成鉗形夾擊（Pincer Movement）
      let nextFlankSide = sq.preferredFlankSign;
      sq.preferredFlankSign = -sq.preferredFlankSign;

      for (let i = 0; i < scoredForSuppress.length; i++) {
        const ag = scoredForSuppress[i].agent;
        const prevRole = ag.squadRole;

        if (i < suppressorCount) {
          ag.squadRole = SQUAD_ROLES.SUPPRESSOR;
          ag.flankSide = 0;
          ag.flankWaypoints = [];
          if (prevRole !== SQUAD_ROLES.SUPPRESSOR && ag.hasVisualTarget) {
            this._comms.callout(ag, 'SUPPRESSING', now);
          }
        } else if (i < suppressorCount + flankerCount) {
          ag.squadRole = SQUAD_ROLES.FLANKER;
          ag.flankSide = nextFlankSide;
          nextFlankSide = -nextFlankSide;

          // 為包抄組計算避開正面火線的側翼迂迴航點
          ag.flankWaypoints = this.computeFlankRoute(ag.position, lkp, ag.flankSide, targetInfo, envAdapter);
          ag.flankWaypointIndex = 0;

          if (prevRole !== SQUAD_ROLES.FLANKER) {
            this._comms.callout(ag, 'FLANKING', now);
          }
        } else {
          ag.squadRole = SQUAD_ROLES.ASSAULTER;
          ag.flankSide = 0;
          ag.flankWaypoints = [];
        }
      }
    }

    /**
     * 計算側翼包抄弧線（確保先向外側脫離玩家正面準星扇區，再從 70°~105° 側翼切入）
     */
    computeFlankRoute(startPos, threatPos, flankSide, targetInfo, envAdapter) {
      const toThreat = GeoMath.normalizeXZ(threatPos.x - startPos.x, threatPos.z - startPos.z);
      const dist = Math.max(6.0, toThreat.len);
      const side = flankSide >= 0 ? 1.0 : -1.0;

      // 側向法線
      const rightX = -toThreat.z * side;
      const rightZ = toThreat.x * side;

      const arcOut = GeoMath.clamp(dist * 0.58, AI_CONFIG.squad.flankArcOffsetMin, AI_CONFIG.squad.flankArcOffsetMax);
      const midX = (startPos.x + threatPos.x) * 0.5 + rightX * arcOut;
      const midZ = (startPos.z + threatPos.z) * 0.5 + rightZ * arcOut;

      const strikeDist = GeoMath.clamp(dist * 0.42, 6.5, 13.0);
      const endX = threatPos.x + rightX * strikeDist - toThreat.x * 2.5;
      const endZ = threatPos.z + rightZ * strikeDist - toThreat.z * 2.5;

      const route = [];
      const addPoint = (x, z) => {
        if (!envAdapter || typeof envAdapter.isPointWalkable !== 'function' || envAdapter.isPointWalkable(x, z)) {
          route.push({ x: x, y: threatPos.y || 0.0, z: z });
        } else {
          // 若外側受阻，向內收縮 35% 再測試
          const ix = GeoMath.lerp(threatPos.x, x, 0.65);
          const iz = GeoMath.lerp(threatPos.z, z, 0.65);
          if (envAdapter.isPointWalkable(ix, iz)) {
            route.push({ x: ix, y: threatPos.y || 0.0, z: iz });
          }
        }
      };

      addPoint(midX, midZ);
      addPoint(endX, endZ);
      return route;
    }

    /**
     * 判斷是否下達投擲手榴彈或閃光彈指令：
     * - 玩家龜守死角／掩體後（campDuration 超過門檻，或小隊無人能直視但 LKP 置信度高）
     * - 嚴格遵守全隊與單兵冷卻，維持公平戰術節奏
     */
    _evaluateSquadOrdnanceOrder(sq, lkp, maxCampDuration, targetInfo, now, envAdapter) {
      const cfg = AI_CONFIG.combat;
      if ((now - sq.lastSquadGrenadeTime) < cfg.grenadeThrowCooldownSquad) return;

      let visualCount = 0;
      for (let i = 0; i < sq.members.length; i++) {
        if (sq.members[i].hasVisualTarget) visualCount++;
      }

      const targetDugIn = maxCampDuration >= cfg.playerCampTimeForGrenade || (visualCount === 0 && (now - sq.sharedLKPTime) < 4.5);
      if (!targetDugIn) return;

      // 挑選位置最適合投擲、仍有庫存且未受重度壓制的士兵
      let bestThrower = null;
      let bestScore = -1e9;
      let chosenType = 'frag';

      for (let i = 0; i < sq.members.length; i++) {
        const ag = sq.members[i];
        if (ag.isReloading || ag.rollTimer > 0.0 || ag.suppression > 0.72) continue;
        if ((now - ag.lastGrenadeThrowTime) < cfg.grenadeThrowCooldownUnit) continue;

        const hasFrag = ag.fragCount > 0;
        const hasFlash = ag.flashCount > 0;
        if (!hasFrag && !hasFlash) continue;

        const dist = GeoMath.distXZ(ag.position.x, ag.position.z, lkp.x, lkp.z);
        if (dist < cfg.grenadeMinRange || dist > cfg.grenadeMaxRange) continue;

        // 確保友軍不在目標爆炸半徑內（寫實防誤傷！）
        let allyTooClose = false;
        for (let j = 0; j < sq.members.length; j++) {
          const mate = sq.members[j];
          if (GeoMath.distXZ(mate.position.x, mate.position.z, lkp.x, lkp.z) < 5.5) {
            allyTooClose = true;
            break;
          }
        }
        if (allyTooClose && !hasFlash) continue;

        // 檢查上方拋物線頂點不被低矮天花板遮擋
        const midHigh = {
          x: (ag.position.x + lkp.x) * 0.5,
          y: Math.max(ag.position.y, lkp.y || 0.0) + 3.6,
          z: (ag.position.z + lkp.z) * 0.5
        };
        const throwOrigin = { x: ag.position.x, y: ag.position.y + 1.55, z: ag.position.z };
        if (envAdapter && typeof envAdapter.hasLineOfSight === 'function') {
          if (!envAdapter.hasLineOfSight(throwOrigin, midHigh)) continue;
        }

        const score = 30.0 - Math.abs(dist - 15.0) - ag.suppression * 20.0;
        if (score > bestScore) {
          bestScore = score;
          bestThrower = ag;
          // 若有包抄組／突擊組即將近身，優先投擲閃光彈配合強攻；否則投擲破片手榴彈逼離掩體
          const hasCloseAssault = sq.members.some((m) =>
            (m.squadRole === SQUAD_ROLES.FLANKER || m.squadRole === SQUAD_ROLES.ASSAULTER) &&
            GeoMath.distXZ(m.position.x, m.position.z, lkp.x, lkp.z) < 12.5
          );
          if (hasCloseAssault && hasFlash) chosenType = 'flash';
          else chosenType = hasFrag ? 'frag' : 'flash';
        }
      }

      if (bestThrower) {
        sq.lastSquadGrenadeTime = now;
        bestThrower.pendingOrdnance = {
          type: chosenType,
          targetPos: { x: lkp.x, y: lkp.y || 0.0, z: lkp.z },
          windupTimer: 0.78 // 拉環舉臂前搖 0.78 秒，搭配語音與手勢提供玩家公平反制窗口
        };
        this._comms.callout(bestThrower, chosenType === 'flash' ? 'THROW_FLASH' : 'THROW_FRAG', now);
      }
    }
  }

  // === [PART 1 END - 請於下方直接貼上 PART 2] ===
 // === [PART 2 / 3 START - 直接接續於 PART 1 結尾] ===

  // ===========================================================================
  // 7. 戰術環境與空間掩體適配層 (TacticalEnvironmentAdapter)
  //    整合 MapPropsCovers / MapBuildings / Three.js 射線與障礙避讓
  // ===========================================================================
  class TacticalEnvironmentAdapter {
    constructor() {
      this.scene = null;
      this.coverBoxes = [];
      this.buildingBoxes = [];
      this.allObstacleBoxes = [];
      this.coverPoints = [];
      this.raycastMeshes = [];
      this.worldBounds = { minX: -95, maxX: 95, minZ: -95, maxZ: 95 };
      this._raycaster = null;
      this._tmpOrigin = null;
      this._tmpDir = null;
      this._lastRefreshTime = -999;
    }

    init(options) {
      const opts = options || {};
      this.scene = opts.scene || (TacticalWarfare.Scene || null);
      if (opts.worldBounds) {
        this.worldBounds = Object.assign({}, this.worldBounds, opts.worldBounds);
      }
      if (global.THREE) {
        this._raycaster = new global.THREE.Raycaster();
        this._tmpOrigin = new global.THREE.Vector3();
        this._tmpDir = new global.THREE.Vector3();
      }
      this.refreshCoverCache(opts.coverMeshes || null);
    }

    /**
     * 掃描場景建築與戰術掩體（向下相容 30_enemy_tactical_ai 的 MapPropsCovers / MapBuildings）
     */
    refreshCoverCache(extraMeshes) {
      this.coverBoxes.length = 0;
      this.buildingBoxes.length = 0;
      this.allObstacleBoxes.length = 0;
      this.coverPoints.length = 0;
      this.raycastMeshes.length = 0;

      const THREE = global.THREE;
      const pushBoxFromEntry = (entry, isBuilding) => {
        if (!entry) return;
        let minX, maxX, minY, maxY, minZ, maxZ;

        if (entry.box && entry.box.min && entry.box.max) {
          minX = entry.box.min.x; maxX = entry.box.max.x;
          minY = entry.box.min.y; maxY = entry.box.max.y;
          minZ = entry.box.min.z; maxZ = entry.box.max.z;
        } else if (typeof entry.minX === 'number' && typeof entry.maxX === 'number') {
          minX = entry.minX; maxX = entry.maxX;
          minY = typeof entry.minY === 'number' ? entry.minY : 0.0;
          maxY = typeof entry.maxY === 'number' ? entry.maxY : (isBuilding ? 4.2 : 1.45);
          minZ = entry.minZ; maxZ = entry.maxZ;
        } else if (THREE && entry.isObject3D) {
          const b3 = new THREE.Box3().setFromObject(entry);
          if (b3.isEmpty()) return;
          minX = b3.min.x; maxX = b3.max.x;
          minY = b3.min.y; maxY = b3.max.y;
          minZ = b3.min.z; maxZ = b3.max.z;
          this.raycastMeshes.push(entry);
        } else {
          return;
        }

        const widthX = maxX - minX;
        const widthZ = maxZ - minZ;
        const height = maxY - minY;
        if (widthX < 0.35 || widthZ < 0.35 || height < 0.65) return;

        const rec = {
          minX, maxX, minY, maxY, minZ, maxZ,
          centerX: (minX + maxX) * 0.5,
          centerZ: (minZ + maxZ) * 0.5,
          widthX,
          widthZ,
          height,
          isLowCover: height >= 0.72 && height <= 1.48,
          isHighCover: height > 1.48,
          isBuilding: !!isBuilding
        };

        if (isBuilding) this.buildingBoxes.push(rec);
        else this.coverBoxes.push(rec);
        this.allObstacleBoxes.push(rec);

        if (entry.mesh && entry.mesh.isObject3D) {
          this.raycastMeshes.push(entry.mesh);
        }
      };

      const collectList = (source, isBuilding) => {
        if (!source) return;
        if (Array.isArray(source)) {
          for (let i = 0; i < source.length; i++) pushBoxFromEntry(source[i], isBuilding);
        } else if (typeof source === 'object') {
          const list = source.boxes || source.covers || source.buildings || source.items || source.meshes;
          if (Array.isArray(list)) {
            for (let i = 0; i < list.length; i++) pushBoxFromEntry(list[i], isBuilding);
          }
        }
      };

      collectList(TacticalWarfare.MapPropsCovers, false);
      collectList(TacticalWarfare.MapBuildings, true);
      if (Array.isArray(extraMeshes)) collectList(extraMeshes, false);

      // 若場景中尚未提供顯式清單，嘗試掃描 scene.children 內標記為掩體/牆體的 Mesh
      if (this.allObstacleBoxes.length === 0 && this.scene && Array.isArray(this.scene.children)) {
        this.scene.traverse((obj) => {
          if (!obj || !obj.isMesh || !obj.visible) return;
          const ud = obj.userData || {};
          if (ud.isCover || ud.isBuilding || ud.isWall || ud.blocksSight || ud.tacticalCover) {
            pushBoxFromEntry(obj, !!(ud.isBuilding || ud.isWall));
          }
        });
      }

      this._generateCoverSampleNodes();
      this._lastRefreshTime = performance.now() * 0.001;
    }

    /**
     * 沿每個掩體四周生成具法線方向與左右邊緣資訊的戰術掩體候選點
     */
    _generateCoverSampleNodes() {
      const standOff = (AI_CONFIG.locomotion.bodyRadius || 0.42) + 0.34;
      const sampleStep = 1.65;

      for (let i = 0; i < this.allObstacleBoxes.length; i++) {
        const b = this.allObstacleBoxes[i];
        if (b.height < 0.78) continue;

        const addEdgeSamples = (axis, fixedCoord, minSpan, maxSpan, nx, nz) => {
          const spanLen = maxSpan - minSpan;
          if (spanLen < 0.65) return;
          const count = Math.max(1, Math.min(5, Math.floor(spanLen / sampleStep) + 1));

          for (let s = 0; s < count; s++) {
            const t = count === 1 ? 0.5 : (0.15 + 0.70 * (s / (count - 1)));
            const along = GeoMath.lerp(minSpan, maxSpan, t);
            const px = axis === 'x' ? along : fixedCoord;
            const pz = axis === 'x' ? fixedCoord : along;

            if (!this.isPointWalkable(px, pz, 0.32)) continue;

            // 計算左右邊角距離，協助 DynamicCoverEvaluator 與 WeaponFireController 精準決定探頭側
            const distToMinEdge = along - minSpan;
            const distToMaxEdge = maxSpan - along;
            this.coverPoints.push({
              x: px,
              y: b.minY || 0.0,
              z: pz,
              normalX: nx,
              normalZ: nz,
              coverHeight: b.height,
              isLowCover: b.isLowCover,
              isHighCover: b.isHighCover,
              boxRef: b,
              nearEdgeLeft: distToMinEdge < 1.15,
              nearEdgeRight: distToMaxEdge < 1.15
            });
          }
        };

        // 四個立面（南/北/西/東）
        addEdgeSamples('x', b.minZ - standOff, b.minX, b.maxX, 0, -1);
        addEdgeSamples('x', b.maxZ + standOff, b.minX, b.maxX, 0, 1);
        addEdgeSamples('z', b.minX - standOff, b.minZ, b.maxZ, -1, 0);
        addEdgeSamples('z', b.maxX + standOff, b.minZ, b.maxZ, 1, 0);
      }
    }

    getCoverCandidates(centerPos, maxRadius) {
      const rSq = maxRadius * maxRadius;
      const out = [];
      for (let i = 0; i < this.coverPoints.length; i++) {
        const pt = this.coverPoints[i];
        const dx = pt.x - centerPos.x;
        const dz = pt.z - centerPos.z;
        if ((dx * dx + dz * dz) <= rSq) {
          out.push(pt);
        }
      }
      return out;
    }

    getGroundY(x, z) {
      if (TacticalWarfare.Terrain && typeof TacticalWarfare.Terrain.getHeightAt === 'function') {
        const h = TacticalWarfare.Terrain.getHeightAt(x, z);
        if (Number.isFinite(h)) return h;
      }
      return 0.0;
    }

    isPointBlockedByCover(x, z, margin) {
      const m = typeof margin === 'number' ? margin : (AI_CONFIG.locomotion.bodyRadius || 0.42);
      for (let i = 0; i < this.allObstacleBoxes.length; i++) {
        const b = this.allObstacleBoxes[i];
        if (x >= (b.minX - m) && x <= (b.maxX + m) && z >= (b.minZ - m) && z <= (b.maxZ + m)) {
          return true;
        }
      }
      return false;
    }

    isPointWalkable(x, z, margin) {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
      const wb = this.worldBounds;
      const pad = 1.2;
      if (x < wb.minX + pad || x > wb.maxX - pad || z < wb.minZ + pad || z > wb.maxZ - pad) {
        return false;
      }
      return !this.isPointBlockedByCover(x, z, margin);
    }

    /**
     * 3D 射線盒體相交快速檢測（Slab Method），兼顧掩體高度（站姿看過低牆、蹲姿被遮蔽）
     */
    _segmentIntersectsBox3D(ax, ay, az, bx, by, bz, box) {
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      let tmin = 0.0;
      let tmax = 1.0;

      const testAxis = (origin, dir, minB, maxB) => {
        if (Math.abs(dir) < 1e-6) {
          return origin >= minB && origin <= maxB;
        }
        const inv = 1.0 / dir;
        let t1 = (minB - origin) * inv;
        let t2 = (maxB - origin) * inv;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        return tmin <= tmax;
      };

      if (!testAxis(ax, dx, box.minX, box.maxX)) return false;
      if (!testAxis(ay, dy, box.minY, box.maxY)) return false;
      if (!testAxis(az, dz, box.minZ, box.maxZ)) return false;
      return tmax >= 0.0 && tmin <= 1.0;
    }

    isSightBlockedByBoxes(ax, az, bx, bz, rayHeight) {
      const y = typeof rayHeight === 'number' ? rayHeight : 1.35;
      for (let i = 0; i < this.allObstacleBoxes.length; i++) {
        const box = this.allObstacleBoxes[i];
        if (this._segmentIntersectsBox3D(ax, y, az, bx, y, bz, box)) {
          return true;
        }
      }
      return false;
    }

    /**
     * 精準 3D 視線與射線檢測：優先使用高速 3D AABB 遮擋，必要時輔以 Three.js Raycaster
     */
    hasLineOfSight(fromPos, toPos) {
      if (!fromPos || !toPos) return false;
      const ax = fromPos.x, ay = fromPos.y, az = fromPos.z;
      const bx = toPos.x, by = toPos.y, bz = toPos.z;

      for (let i = 0; i < this.allObstacleBoxes.length; i++) {
        if (this._segmentIntersectsBox3D(ax, ay, az, bx, by, bz, this.allObstacleBoxes[i])) {
          return false;
        }
      }

      if (this._raycaster && this.raycastMeshes.length > 0) {
        const dx = bx - ax;
        const dy = by - ay;
        const dz = bz - az;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 0.05) return true;

        this._tmpOrigin.set(ax, ay, az);
        this._tmpDir.set(dx / dist, dy / dist, dz / dist);
        this._raycaster.set(this._tmpOrigin, this._tmpDir);
        this._raycaster.near = 0.05;
        this._raycaster.far = dist - 0.12;
        const hits = this._raycaster.intersectObjects(this.raycastMeshes, true);
        if (hits && hits.length > 0) return false;
      }

      return true;
    }

    /**
     * 局部障礙繞行（多觸鬚前探 + 貼牆切向滑行），避免 AI 卡牆角或抽搐
     */
    steerAroundObstacles(pos, desiredDirX, desiredDirZ, probeDist) {
      const norm = GeoMath.normalizeXZ(desiredDirX, desiredDirZ);
      if (norm.len < 1e-4) return { x: 0, z: 0 };

      const lookAhead = typeof probeDist === 'number' ? probeDist : 1.35;
      const bodyR = (AI_CONFIG.locomotion.bodyRadius || 0.42) + 0.10;
      const baseYaw = GeoMath.directionToYaw(norm.x, norm.z);

      const testOffsets = [0, 0.42, -0.42, 0.85, -0.85, 1.30, -1.30, 1.85, -1.85];
      for (let i = 0; i < testOffsets.length; i++) {
        const yaw = baseYaw + testOffsets[i];
        const fwd = GeoMath.yawToForwardXZ(yaw);
        const midX = pos.x + fwd.x * (lookAhead * 0.55);
        const midZ = pos.z + fwd.z * (lookAhead * 0.55);
        const endX = pos.x + fwd.x * lookAhead;
        const endZ = pos.z + fwd.z * lookAhead;
        if (this.isPointWalkable(midX, midZ, bodyR) && this.isPointWalkable(endX, endZ, bodyR)) {
          return { x: fwd.x, z: fwd.z };
        }
      }

      return { x: norm.x, z: norm.z };
    }

    /**
     * 估算目標所在位置的光影可見度（0.35 陰影處 ~ 1.0 明亮空曠處），供感官系統衰減偵測速度
     */
    getLightLevelAt(pos) {
      if (!pos) return 1.0;
      if (TacticalWarfare.Environment && typeof TacticalWarfare.Environment.getLightLevelAt === 'function') {
        const lv = TacticalWarfare.Environment.getLightLevelAt(pos);
        if (Number.isFinite(lv)) return GeoMath.clamp(lv, 0.25, 1.15);
      }

      // 啟發式陰影估算：緊貼高建築或高掩體背陰處時降低光影係數
      let shadowFactor = 1.0;
      for (let i = 0; i < this.buildingBoxes.length; i++) {
        const b = this.buildingBoxes[i];
        const nearX = GeoMath.clamp(pos.x, b.minX, b.maxX);
        const nearZ = GeoMath.clamp(pos.z, b.minZ, b.maxZ);
        const dist = GeoMath.distXZ(pos.x, pos.z, nearX, nearZ);
        if (dist < 2.6 && b.height >= 2.8) {
          shadowFactor = Math.min(shadowFactor, 0.68);
        }
      }
      return shadowFactor;
    }

    /**
     * 將士兵位置推離任何穿透的掩體／邊界（確保碰撞穩定）
     */
    resolveObstacleCollision(pos) {
      const m = AI_CONFIG.locomotion.bodyRadius || 0.42;
      for (let i = 0; i < this.allObstacleBoxes.length; i++) {
        const b = this.allObstacleBoxes[i];
        const minX = b.minX - m;
        const maxX = b.maxX + m;
        const minZ = b.minZ - m;
        const maxZ = b.maxZ + m;
        if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
          const penLeft = pos.x - minX;
          const penRight = maxX - pos.x;
          const penBack = pos.z - minZ;
          const penFront = maxZ - pos.z;
          const minPen = Math.min(penLeft, penRight, penBack, penFront);
          if (minPen === penLeft) pos.x = minX;
          else if (minPen === penRight) pos.x = maxX;
          else if (minPen === penBack) pos.z = minZ;
          else pos.z = maxZ;
        }
      }

      const wb = this.worldBounds;
      pos.x = GeoMath.clamp(pos.x, wb.minX + 1.0, wb.maxX - 1.0);
      pos.z = GeoMath.clamp(pos.z, wb.minZ + 1.0, wb.maxZ - 1.0);
    }
  }

  // ===========================================================================
  // 8. 投擲物彈道與威脅預警管理系統 (OrdnanceAndThreatManager)
  //    管理敵方破片手榴彈／閃光彈物理，並追蹤玩家手榴彈驅動 AI 翻滾迴避
  // ===========================================================================
  class OrdnanceAndThreatManager {
    constructor(sensorySystem, commsSystem) {
      this._sensory = sensorySystem;
      this._comms = commsSystem;
      this.activeOrdnance = [];
      this.incomingThreats = [];
      this._seq = 1;
    }

    reset() {
      this.activeOrdnance.length = 0;
      this.incomingThreats.length = 0;
    }

    /**
     * 供外部武器系統通報玩家投擲的手榴彈／爆裂物位置
     */
    registerIncomingThreat(threat) {
      if (!threat || !threat.position) return;
      const id = threat.id || ('player_nade_' + (this._seq++));
      const existing = this.incomingThreats.find((t) => t.id === id);
      if (existing) {
        existing.position.x = threat.position.x;
        existing.position.y = threat.position.y || 0.0;
        existing.position.z = threat.position.z;
        if (typeof threat.fuseRemaining === 'number') existing.fuseRemaining = threat.fuseRemaining;
        return;
      }

      this.incomingThreats.push({
        id: id,
        type: threat.type || 'frag',
        source: threat.source || 'player',
        position: {
          x: threat.position.x,
          y: threat.position.y || 0.0,
          z: threat.position.z
        },
        dangerRadius: typeof threat.dangerRadius === 'number' ? threat.dangerRadius : 7.8,
        fuseRemaining: typeof threat.fuseRemaining === 'number' ? threat.fuseRemaining : 2.6,
        alertedAgents: new Set()
      });
    }

    removeIncomingThreat(id) {
      for (let i = this.incomingThreats.length - 1; i >= 0; i--) {
        if (this.incomingThreats[i].id === id) {
          this.incomingThreats.splice(i, 1);
          break;
        }
      }
    }

    /**
     * 敵軍士兵正式出手投擲手榴彈或閃光彈
     */
    spawnEnemyOrdnance(agent, type, targetPos, now) {
      const origin = {
        x: agent.position.x,
        y: agent.position.y + (agent.isCrouching ? 1.15 : 1.52),
        z: agent.position.z
      };

      const dist = GeoMath.distXZ(origin.x, origin.z, targetPos.x, targetPos.z);
      const flightTime = GeoMath.clamp(dist / 13.5, 0.55, 1.55);
      const gravity = 9.81;

      // 輕微人為投擲誤差，維持真實感與公平反制空間
      const scatter = type === 'flash' ? 1.15 : 1.45;
      const aimTarget = {
        x: targetPos.x + GeoMath.randRange(-scatter, scatter),
        y: (targetPos.y || 0.0) + 0.15,
        z: targetPos.z + GeoMath.randRange(-scatter, scatter)
      };

      const vel = GeoMath.solveBallisticVelocity(origin, aimTarget, flightTime, gravity);
      const fuseTime = type === 'flash' ? Math.max(1.15, flightTime + 0.38) : Math.max(2.15, flightTime + 0.85);
      const item = {
        id: 'enemy_ord_' + (this._seq++),
        ownerId: agent.id,
        squadId: agent.squadId,
        type: type, // 'frag' | 'flash'
        position: { x: origin.x, y: origin.y, z: origin.z },
        velocity: { x: vel.x, y: vel.y, z: vel.z },
        gravity: gravity,
        fuseRemaining: fuseTime,
        dangerRadius: type === 'flash' ? 9.5 : 7.5,
        bounces: 0,
        spawnTime: now,
        detonated: false
      };

      this.activeOrdnance.push(item);

      if (type === 'flash') agent.flashCount = Math.max(0, (agent.flashCount || 0) - 1);
      else agent.fragCount = Math.max(0, (agent.fragCount || 0) - 1);
      agent.lastGrenadeThrowTime = now;

      if (EventBus && typeof EventBus.emit === 'function') {
        EventBus.emit(Events.ENEMY_GRENADE_THROWN || 'enemy:grenade:thrown', {
          id: item.id,
          ownerId: agent.id,
          type: item.type,
          origin: { x: origin.x, y: origin.y, z: origin.z },
          velocity: { x: vel.x, y: vel.y, z: vel.z },
          targetPos: aimTarget,
          fuseTime: fuseTime
        });
      }

      return item;
    }

    /**
     * 取得對單一士兵最具威脅的爆裂物（包含玩家手榴彈與誤彈回的友軍手榴彈）
     */
    getAllActiveDangerZones() {
      const list = [];
      for (let i = 0; i < this.incomingThreats.length; i++) {
        list.push(this.incomingThreats[i]);
      }
      for (let i = 0; i < this.activeOrdnance.length; i++) {
        const o = this.activeOrdnance[i];
        if (!o.detonated && o.type === 'frag' && o.fuseRemaining < 2.2) {
          list.push(o);
        }
      }
      return list;
    }

    findNearestGrenadeThreat(agent, now) {
      const dangers = this.getAllActiveDangerZones();
      let closest = null;
      let minDist = Infinity;

      for (let i = 0; i < dangers.length; i++) {
        const d = dangers[i];
        const dist = GeoMath.distXZ(agent.position.x, agent.position.z, d.position.x, d.position.z);
        const radius = (d.dangerRadius || 7.5) + 0.85;
        if (dist <= radius && dist < minDist) {
          minDist = dist;
          closest = d;
        }
      }

      if (closest && closest.alertedAgents && !closest.alertedAgents.has(agent.id)) {
        closest.alertedAgents.add(agent.id);
        if (this._comms && typeof this._comms.callout === 'function') {
          this._comms.callout(agent, 'GRENADE_INCOMING', now);
        }
      }
      return closest ? { threat: closest, dist: minDist } : null;
    }

    step(dt, now, targetInfo, envAdapter) {
      // 1. 更新玩家手榴彈倒數
      for (let i = this.incomingThreats.length - 1; i >= 0; i--) {
        const th = this.incomingThreats[i];
        th.fuseRemaining -= dt;
        if (th.fuseRemaining <= -0.25) {
          this.incomingThreats.splice(i, 1);
        }
      }

      // 2. 步進敵方投擲物物理與引爆
      for (let i = this.activeOrdnance.length - 1; i >= 0; i--) {
        const o = this.activeOrdnance[i];
        o.fuseRemaining -= dt;

        const nextX = o.position.x + o.velocity.x * dt;
        const nextZ = o.position.z + o.velocity.z * dt;
        o.velocity.y -= o.gravity * dt;
        let nextY = o.position.y + o.velocity.y * dt;

        // 水平碰撞掩體反彈
        if (envAdapter && envAdapter.isPointBlockedByCover(nextX, nextZ, 0.12)) {
          o.velocity.x *= -0.45;
          o.velocity.z *= -0.45;
          o.bounces++;
        } else {
          o.position.x = nextX;
          o.position.z = nextZ;
        }

        // 落地反彈與滾動阻尼
        const groundY = envAdapter ? envAdapter.getGroundY(o.position.x, o.position.z) : 0.0;
        if (nextY <= groundY + 0.08) {
          nextY = groundY + 0.08;
          if (Math.abs(o.velocity.y) > 1.25) {
            o.velocity.y = -o.velocity.y * 0.36;
            o.velocity.x *= 0.62;
            o.velocity.z *= 0.62;
            o.bounces++;
            if (this._sensory) {
              this._sensory.emitSound({
                type: 'grenade_bounce',
                position: { x: o.position.x, y: nextY, z: o.position.z },
                radius: 14.0,
                priority: 0.75,
                source: 'enemy'
              });
            }
          } else {
            o.velocity.y = 0.0;
            o.velocity.x *= Math.max(0.0, 1.0 - 4.2 * dt);
            o.velocity.z *= Math.max(0.0, 1.0 - 4.2 * dt);
          }
        }
        o.position.y = nextY;

        if (EventBus && typeof EventBus.emit === 'function') {
          EventBus.emit(Events.ENEMY_GRENADE_UPDATE || 'enemy:grenade:update', {
            id: o.id,
            type: o.type,
            position: o.position,
            fuseRemaining: o.fuseRemaining
          });
        }

        if (o.fuseRemaining <= 0.0 && !o.detonated) {
          this._detonateOrdnance(o, targetInfo, envAdapter, now);
          this.activeOrdnance.splice(i, 1);
        }
      }
    }

    _detonateOrdnance(ord, targetInfo, envAdapter, now) {
      ord.detonated = true;

      if (this._sensory) {
        this._sensory.emitSound({
          type: 'explosion',
          position: { x: ord.position.x, y: ord.position.y, z: ord.position.z },
          radius: ord.type === 'flash' ? 32.0 : 54.0,
          priority: 1.0,
          source: 'enemy'
        });
      }

      let playerDamage = 0;
      let playerFlashIntensity = 0;

      if (targetInfo && targetInfo.alive && targetInfo.position) {
        const pPos = targetInfo.position;
        const pEye = { x: pPos.x, y: (pPos.y || 0) + (targetInfo.eyeHeight || 1.6), z: pPos.z };
        const blastOrigin = { x: ord.position.x, y: ord.position.y + 0.25, z: ord.position.z };
        const dist = GeoMath.dist3D(blastOrigin, pEye);
        const hasLos = !envAdapter || envAdapter.hasLineOfSight(blastOrigin, pEye);

        if (ord.type === 'frag') {
          const maxR = 7.8;
          if (dist < maxR) {
            const falloff = GeoMath.clamp(1.0 - dist / maxR, 0.0, 1.0);
            const coverMitigation = hasLos ? 1.0 : 0.28;
            playerDamage = Math.round(78.0 * falloff * falloff * coverMitigation);
          }
        } else if (ord.type === 'flash') {
          const maxR = 13.5;
          if (dist < maxR && hasLos) {
            const distFactor = GeoMath.clamp(1.0 - dist / maxR, 0.15, 1.0);
            // 玩家若背對閃光彈，致盲大幅減輕
            let facingFactor = 0.45;
            if (typeof targetInfo.yaw === 'number') {
              const pFwd = GeoMath.yawToForwardXZ(targetInfo.yaw);
              const toFlash = GeoMath.normalizeXZ(ord.position.x - pPos.x, ord.position.z - pPos.z);
              const dot = pFwd.x * toFlash.x + pFwd.z * toFlash.z;
              facingFactor = dot > 0.25 ? 1.0 : (dot > -0.25 ? 0.55 : 0.22);
            }
            playerFlashIntensity = GeoMath.clamp(distFactor * facingFactor, 0.0, 1.0);
          }
        }
      }

      if (EventBus && typeof EventBus.emit === 'function') {
        EventBus.emit(Events.ENEMY_GRENADE_DETONATED || 'enemy:grenade:detonated', {
          id: ord.id,
          ownerId: ord.ownerId,
          type: ord.type,
          position: { x: ord.position.x, y: ord.position.y, z: ord.position.z },
          damageToPlayer: playerDamage,
          flashIntensity: playerFlashIntensity,
          time: now
        });

        if (playerDamage > 0) {
          EventBus.emit(Events.PLAYER_DAMAGED || 'player:damaged', {
            amount: playerDamage,
            sourceId: ord.ownerId,
            weaponType: 'frag_grenade',
            origin: ord.position
          });
        }
        if (playerFlashIntensity > 0.08) {
          EventBus.emit(Events.PLAYER_FLASHBANGED || 'player:flashbanged', {
            intensity: playerFlashIntensity,
            duration: 1.4 + playerFlashIntensity * 2.8,
            origin: ord.position
          });
        }
      }
    }
  }

  // ===========================================================================
  // 9. 武器檔案、掩體交戰微循環（探頭點射／盲射／壓制）與射擊控制器
  //    WeaponFireController
  // ===========================================================================
  const WEAPON_PROFILES = Object.freeze({
    assault_rifle: {
      id: 'assault_rifle',
      magSize: 30,
      rpm: 620,
      damage: 13,
      optimalRangeMin: 10.0,
      optimalRangeMax: 34.0,
      maxEffectiveRange: 55.0,
      burstMin: 3,
      burstMax: 6,
      suppressBurstMin: 6,
      suppressBurstMax: 11,
      burstPauseMin: 0.42,
      burstPauseMax: 0.88,
      baseSpreadDeg: 1.65,
      moveSpreadPenaltyDeg: 2.35,
      blindfireSpreadDeg: 7.40,
      reloadTimeTactical: 2.15,
      reloadTimeEmpty: 2.65,
      fireKickIntensity: 0.92,
      soundRadius: 56.0
    },
    smg_cqb: {
      id: 'smg_cqb',
      magSize: 32,
      rpm: 780,
      damage: 10,
      optimalRangeMin: 4.0,
      optimalRangeMax: 18.0,
      maxEffectiveRange: 34.0,
      burstMin: 4,
      burstMax: 8,
      suppressBurstMin: 8,
      suppressBurstMax: 14,
      burstPauseMin: 0.32,
      burstPauseMax: 0.68,
      baseSpreadDeg: 2.25,
      moveSpreadPenaltyDeg: 1.75,
      blindfireSpreadDeg: 8.20,
      reloadTimeTactical: 1.85,
      reloadTimeEmpty: 2.30,
      fireKickIntensity: 0.72,
      soundRadius: 46.0
    },
    lmg_suppressor: {
      id: 'lmg_suppressor',
      magSize: 75,
      rpm: 560,
      damage: 14,
      optimalRangeMin: 14.0,
      optimalRangeMax: 44.0,
      maxEffectiveRange: 62.0,
      burstMin: 6,
      burstMax: 12,
      suppressBurstMin: 12,
      suppressBurstMax: 20,
      burstPauseMin: 0.55,
      burstPauseMax: 1.05,
      baseSpreadDeg: 2.30,
      moveSpreadPenaltyDeg: 3.40,
      blindfireSpreadDeg: 8.60,
      reloadTimeTactical: 3.60,
      reloadTimeEmpty: 4.20,
      fireKickIntensity: 1.18,
      soundRadius: 68.0
    },
    marksman_dmr: {
      id: 'marksman_dmr',
      magSize: 15,
      rpm: 240,
      damage: 24,
      optimalRangeMin: 22.0,
      optimalRangeMax: 58.0,
      maxEffectiveRange: 72.0,
      burstMin: 1,
      burstMax: 3,
      suppressBurstMin: 3,
      suppressBurstMax: 5,
      burstPauseMin: 0.65,
      burstPauseMax: 1.20,
      baseSpreadDeg: 0.85,
      moveSpreadPenaltyDeg: 3.10,
      blindfireSpreadDeg: 6.50,
      reloadTimeTactical: 2.35,
      reloadTimeEmpty: 2.85,
      fireKickIntensity: 1.15,
      soundRadius: 64.0
    }
  });

  const COVER_SUBSTATES = Object.freeze({
    HIDDEN: 'hidden',
    PEEK_AIM: 'peek_aim',
    BLIND_FIRE: 'blind_fire',
    RELOAD_HIDDEN: 'reload_hidden'
  });

  class WeaponFireController {
    constructor(ikAdapter, sensorySystem, commsSystem) {
      this._ikAdapter = ikAdapter;
      this._sensory = sensorySystem;
      this._comms = commsSystem;
    }

    getProfile(weaponId) {
      return WEAPON_PROFILES[weaponId] || WEAPON_PROFILES.assault_rifle;
    }

    /**
     * 啟動換彈（區分戰術換彈與空倉換彈，並通知無線電與 27-IK 姿態）
     */
    startReload(agent, now) {
      if (agent.isReloading) return false;
      const profile = this.getProfile(agent.weaponType);
      if (agent.ammo >= profile.magSize) return false;

      const isEmpty = agent.ammo <= 0;
      agent.isReloading = true;
      agent.isFiring = false;
      agent.isBlindFiring = false;
      agent.burstShotsLeft = 0;
      agent.reloadDuration = isEmpty ? profile.reloadTimeEmpty : profile.reloadTimeTactical;
      agent.reloadTimer = agent.reloadDuration;
      agent.coverSubstate = COVER_SUBSTATES.RELOAD_HIDDEN;
      agent.targetPeekAmount = 0.0;
      agent.isCrouching = true;

      if (this._comms) {
        this._comms.callout(agent, 'RELOADING', now);
      }
      if (this._ikAdapter && typeof this._ikAdapter.triggerGesture === 'function') {
        const reloadGest = (GESTURE_TYPES && GESTURE_TYPES.RELOAD) ? GESTURE_TYPES.RELOAD : 'reload';
        this._ikAdapter.triggerGesture(agent.id, reloadGest, Math.min(1.4, agent.reloadDuration * 0.7));
      }
      return true;
    }

    stepReload(agent, dt) {
      if (!agent.isReloading) return false;
      agent.reloadTimer -= dt;
      agent.isFiring = false;
      agent.isBlindFiring = false;
      agent.targetPeekAmount = 0.0;

      if (agent.reloadTimer <= 0.0) {
        const profile = this.getProfile(agent.weaponType);
        agent.ammo = profile.magSize;
        agent.isReloading = false;
        agent.reloadTimer = 0.0;
        agent.coverSubstate = COVER_SUBSTATES.HIDDEN;
        agent.coverSubstateTimer = GeoMath.randRange(0.22, 0.45);
        return false;
      }
      return true;
    }

    /**
     * 掩體後方戰術微循環：交替執行縮回觀察、探頭點射、高壓制盲射、縮回換彈
     */
    stepCoverCombatCycle(agent, threatPos, hasDirectSight, isSuppressiveOrder, dt, now, envAdapter, allAgents) {
      const profile = this.getProfile(agent.weaponType);

      // 彈匣見底強制縮回換彈
      if (agent.ammo <= 0) {
        this.startReload(agent, now);
        return;
      }
      if (this.stepReload(agent, dt)) {
        return;
      }

      agent.coverSubstateTimer = Math.max(0.0, (agent.coverSubstateTimer || 0.0) - dt);
      const cover = agent.currentCover;
      const isLowCover = !!(cover && cover.isLowCover);

      // 決定探頭方向（左/右邊緣或低牆上方）
      if (cover && typeof cover.peekSide === 'number') {
        agent.peekSide = cover.peekSide;
      } else if (!agent.peekSide) {
        agent.peekSide = (agent.idNum % 2 === 0) ? 1 : -1;
      }

      // 狀態轉換判定
      if (agent.coverSubstateTimer <= 0.0) {
        if (agent.coverSubstate === COVER_SUBSTATES.HIDDEN) {
          // 掩體內安全空檔若彈藥偏低（< 30%），優先戰術換彈
          if (agent.ammo < profile.magSize * 0.30 && !isSuppressiveOrder) {
            this.startReload(agent, now);
            return;
          }

          // 重度壓制時：以盲射還擊或繼續縮頭；中輕壓制時：果斷探頭點射
          if (agent.suppression > 0.68) {
            if (Math.random() < 0.45 && threatPos) {
              agent.coverSubstate = COVER_SUBSTATES.BLIND_FIRE;
              agent.coverSubstateTimer = GeoMath.randRange(0.85, 1.55);
              agent.burstShotsLeft = GeoMath.randInt(4, 8);
              agent.isBlindFiring = true;
            } else {
              agent.coverSubstate = COVER_SUBSTATES.HIDDEN;
              agent.coverSubstateTimer = GeoMath.randRange(0.65, 1.25);
              agent.isBlindFiring = false;
            }
          } else {
            agent.coverSubstate = COVER_SUBSTATES.PEEK_AIM;
            const peekLen = isSuppressiveOrder
              ? GeoMath.randRange(1.55, 2.55)
              : GeoMath.randRange(1.10, 2.05);
            agent.coverSubstateTimer = peekLen;
            agent.isBlindFiring = false;
            agent.burstShotsLeft = isSuppressiveOrder
              ? GeoMath.randInt(profile.suppressBurstMin, profile.suppressBurstMax)
              : GeoMath.randInt(profile.burstMin, profile.burstMax);
            // 偶爾切換左右探頭邊緣，避免讓玩家死架同一點
            if (cover && cover.canPeekLeft && cover.canPeekRight && Math.random() < 0.35) {
              agent.peekSide = -agent.peekSide;
            }
          }
        } else {
          // 從探頭或盲射縮回掩體
          agent.coverSubstate = COVER_SUBSTATES.HIDDEN;
          const hideLen = isSuppressiveOrder
            ? GeoMath.randRange(0.55, 1.05)
            : GeoMath.randRange(0.75, 1.55) + agent.suppression * 0.65;
          agent.coverSubstateTimer = hideLen;
          agent.isBlindFiring = false;
          agent.isFiring = false;
        }
      }

      // 依目前微循環子狀態套用姿態與開火
      if (agent.coverSubstate === COVER_SUBSTATES.HIDDEN) {
        agent.isCrouching = true;
        agent.targetPeekAmount = 0.0;
        agent.isBlindFiring = false;
        agent.isFiring = false;
      } else if (agent.coverSubstate === COVER_SUBSTATES.BLIND_FIRE) {
        agent.isCrouching = true;
        agent.targetPeekAmount = isLowCover ? 0.28 : 0.42;
        agent.isBlindFiring = true;
        if (threatPos) {
          this.tryFireAt(agent, threatPos, {
            isSuppressive: true,
            isBlindFire: true,
            hasDirectSight: false
          }, dt, now, envAdapter, allAgents);
        }
      } else if (agent.coverSubstate === COVER_SUBSTATES.PEEK_AIM) {
        // 低牆探頭起身（站姿）；高牆掩體保持半蹲或站姿側身探頭
        agent.isCrouching = !isLowCover && (agent.suppression > 0.35);
        agent.targetPeekAmount = isLowCover ? 0.35 : 0.92;
        agent.isBlindFiring = false;

        // 必須探出到位（>= 0.55 或低牆起身完成）才開火，避免穿牆射擊
        const peekReady = isLowCover ? (!agent.isCrouching) : (agent.peekAmount >= 0.55);
        if (peekReady && threatPos) {
          this.tryFireAt(agent, threatPos, {
            isSuppressive: isSuppressiveOrder || !hasDirectSight,
            isBlindFire: false,
            hasDirectSight: hasDirectSight
          }, dt, now, envAdapter, allAgents);
        } else {
          agent.isFiring = false;
        }
      }
    }

    /**
     * 計算寫實槍口世界座標（含站/蹲高度與掩體探頭側向偏移）
     */
    computeMuzzlePosition(agent) {
      const loc = AI_CONFIG.locomotion;
      const fwd = GeoMath.yawToForwardXZ(agent.aimYaw !== undefined ? agent.aimYaw : agent.yaw);
      const right = GeoMath.yawToRightXZ(agent.aimYaw !== undefined ? agent.aimYaw : agent.yaw);

      let height = agent.isCrouching ? (loc.muzzleHeightCrouch || 0.92) : (loc.muzzleHeightStand || 1.34);
      if (agent.isBlindFiring) {
        height += 0.32; // 盲射時將槍身舉高至掩體上方或側面伸出
      }

      const lateralPeek = (agent.peekSide || 0) * (agent.peekAmount || 0) * 0.46;
      const shoulderRight = 0.18 + lateralPeek;
      const forwardOffset = 0.62;

      return {
        x: agent.position.x + fwd.x * forwardOffset + right.x * shoulderRight,
        y: (agent.position.y || 0.0) + height,
        z: agent.position.z + fwd.z * forwardOffset + right.z * shoulderRight
      };
    }

    /**
     * 防誤傷射線檢查：開火前確認火線上沒有友軍
     */
    _isFriendlyInLineOfFire(shooter, muzzle, targetPos, allAgents) {
      if (!Array.isArray(allAgents)) return false;
      for (let i = 0; i < allAgents.length; i++) {
        const mate = allAgents[i];
        if (!mate || !mate.alive || mate.id === shooter.id) continue;
        const dSeg = GeoMath.pointToSegmentDistXZ(
          mate.position.x, mate.position.z,
          muzzle.x, muzzle.z,
          targetPos.x, targetPos.z
        );
        if (dSeg < 0.72) {
          const distToMate = GeoMath.distXZ(muzzle.x, muzzle.z, mate.position.x, mate.position.z);
          const distToTarget = GeoMath.distXZ(muzzle.x, muzzle.z, targetPos.x, targetPos.z);
          if (distToMate < distToTarget) return true;
        }
      }
      return false;
    }

    /**
     * 執行單次點射／壓制射擊判定，含射速、點射間隔、散布與事件發送
     */
    tryFireAt(agent, targetPos, opts, dt, now, envAdapter, allAgents) {
      if (!agent.alive || agent.isReloading || agent.rollTimer > 0.0 || !targetPos) {
        agent.isFiring = false;
        return false;
      }

      const profile = this.getProfile(agent.weaponType);
      if (agent.ammo <= 0) {
        this.startReload(agent, now);
        return false;
      }

      const options = opts || {};
      const isSuppressive = !!options.isSuppressive;
      const isBlindFire = !!options.isBlindFire;
      const hasDirectSight = !!options.hasDirectSight;

      // 槍口朝向必須已大致對準目標，防止側面歪槍射擊
      const toTargetYaw = GeoMath.directionToYaw(targetPos.x - agent.position.x, targetPos.z - agent.position.z);
      const yawErr = Math.abs(GeoMath.angleDelta(agent.aimYaw !== undefined ? agent.aimYaw : agent.yaw, toTargetYaw));
      const maxFireAngle = isBlindFire ? (32.0 * DEG2RAD) : (16.0 * DEG2RAD);
      if (yawErr > maxFireAngle) {
        agent.isFiring = false;
        return false;
      }

      // 射程過遠時，非火力壓制則不浪費彈藥
      const dist = GeoMath.distXZ(agent.position.x, agent.position.z, targetPos.x, targetPos.z);
      if (dist > profile.maxEffectiveRange && !isSuppressive) {
        agent.isFiring = false;
        return false;
      }

      // 點射停頓冷卻
      agent.fireCooldown = Math.max(0.0, (agent.fireCooldown || 0.0) - dt);
      agent.burstPauseTimer = Math.max(0.0, (agent.burstPauseTimer || 0.0) - dt);
      if (agent.burstPauseTimer > 0.0) {
        agent.isFiring = false;
        return false;
      }

      if ((agent.burstShotsLeft || 0) <= 0) {
        agent.burstShotsLeft = isSuppressive
          ? GeoMath.randInt(profile.suppressBurstMin, profile.suppressBurstMax)
          : GeoMath.randInt(profile.burstMin, profile.burstMax);
      }

      if (agent.fireCooldown > 0.0) {
        agent.isFiring = true;
        return false;
      }

      const muzzle = this.computeMuzzlePosition(agent);

      // 非盲射且非壓制時，必須確保槍口不被自家掩體近距離阻擋
      if (!isBlindFire && !isSuppressive && envAdapter) {
        const aimPoint = {
          x: targetPos.x,
          y: (targetPos.y || 0.0) + (options.targetHeightOffset || 1.25),
          z: targetPos.z
        };
        if (!envAdapter.hasLineOfSight(muzzle, aimPoint)) {
          agent.isFiring = false;
          return false;
        }
      }

      // 防止誤傷友軍
      if (this._isFriendlyInLineOfFire(agent, muzzle, targetPos, allAgents)) {
        agent.isFiring = false;
        return false;
      }

      // === 正式擊發 ===
      agent.ammo = Math.max(0, agent.ammo - 1);
      agent.burstShotsLeft = Math.max(0, agent.burstShotsLeft - 1);
      agent.fireCooldown = 60.0 / profile.rpm;
      agent.isFiring = true;
      agent.lastFireTime = now;

      if (agent.burstShotsLeft <= 0) {
        agent.burstPauseTimer = GeoMath.randRange(profile.burstPauseMin, profile.burstPauseMax) *
          (1.0 + agent.suppression * 0.55);
      }

      // 計算寫實彈道散布（考量移動速度、壓制值、盲射、距離與初次開火公平寬限）
      const speed = Math.hypot(agent.velocity.x || 0, agent.velocity.z || 0);
      const speedNorm = GeoMath.clamp(speed / 3.2, 0.0, 1.0);
      const firstShotGrace = ((now - (agent.firstSightTime || now)) < 0.85) ? 2.1 : 0.0;
      let spreadDeg = profile.baseSpreadDeg +
        speedNorm * profile.moveSpreadPenaltyDeg +
        agent.suppression * 3.15 +
        firstShotGrace;

      if (isBlindFire) spreadDeg += profile.blindfireSpreadDeg;
      else if (isSuppressive && !hasDirectSight) spreadDeg += 2.60;

      const spreadRad = spreadDeg * DEG2RAD;
      const aimY = (targetPos.y || 0.0) + (options.targetHeightOffset || 1.18);
      const dx = targetPos.x - muzzle.x;
      const dy = aimY - muzzle.y;
      const dz = targetPos.z - muzzle.z;
      const rawDist = Math.max(0.1, Math.hypot(dx, dy, dz));

      // 在目標平面套用高斯近似隨機散布
      const randYaw = (Math.random() - Math.random()) * spreadRad;
      const randPitch = (Math.random() - Math.random()) * spreadRad * 0.85;
      const baseYaw = Math.atan2(dx, dz) + randYaw;
      const basePitch = Math.asin(GeoMath.clamp(dy / rawDist, -0.95, 0.95)) + randPitch;
      const cosP = Math.cos(basePitch);
      const shotDir = {
        x: Math.sin(baseYaw) * cosP,
        y: Math.sin(basePitch),
        z: Math.cos(baseYaw) * cosP
      };

      const impactPoint = {
        x: muzzle.x + shotDir.x * rawDist,
        y: muzzle.y + shotDir.y * rawDist,
        z: muzzle.z + shotDir.z * rawDist
      };

      // 回傳 27_enemy_upper_lower_ik 擊發後座力（驅動上半身槍口跳動與手臂回饋）
      if (this._ikAdapter && typeof this._ikAdapter.notifyFireKick === 'function') {
        this._ikAdapter.notifyFireKick(agent.id, profile.fireKickIntensity * (isBlindFire ? 1.2 : 1.0));
      }

      // 觸發聲學系統（槍聲吸引附近單位與同步戰鬥感知）
      if (this._sensory) {
        this._sensory.emitSound({
          type: 'gunshot',
          position: muzzle,
          radius: profile.soundRadius,
          priority: 0.72,
          source: 'enemy',
          emitterId: agent.id
        });
      }

      // 派發開火事件（向下相容 30_enemy_tactical_ai 的事件格式）
      if (EventBus && typeof EventBus.emit === 'function') {
        EventBus.emit(Events.ENEMY_FIRED || 'enemy:fired', {
          soldierId: agent.id,
          squadId: agent.squadId,
          weaponType: profile.id,
          damage: profile.damage,
          muzzlePos: muzzle,
          direction: shotDir,
          targetPos: impactPoint,
          isSuppressive: isSuppressive,
          isBlindFire: isBlindFire,
          ammoLeft: agent.ammo,
          spreadDeg: spreadDeg
        });
      }

      return true;
    }
  }

  // ===========================================================================
  // 10. 單兵戰術大腦與行為決策有限狀態機 (TacticalBrainFSM)
  //     整合感官記憶、掩體評估、小隊分工（壓制/包抄）、翻滾迴避與 27-IK 姿態意圖
  // ===========================================================================
  const AI_STATES = Object.freeze({
    PATROL: 'PATROL',
    INVESTIGATE_SEARCH: 'INVESTIGATE_SEARCH',
    ADVANCE_TACTICAL: 'ADVANCE_TACTICAL',
    MOVE_TO_COVER: 'MOVE_TO_COVER',
    ENGAGE_IN_COVER: 'ENGAGE_IN_COVER',
    SUPPRESS_HOLD: 'SUPPRESS_HOLD',
    FLANK_MANEUVER: 'FLANK_MANEUVER',
    TACTICAL_STRAFE: 'TACTICAL_STRAFE',
    RELOAD_COVER: 'RELOAD_COVER',
    THROW_ORDNANCE: 'THROW_ORDNANCE',
    COMBAT_ROLL: 'COMBAT_ROLL',
    EVADE_GRENADE: 'EVADE_GRENADE'
  });

  class TacticalBrainFSM {
    constructor(coverEvaluator, weaponCtrl, ordnanceMgr, commsSystem, sensorySystem, ikAdapter) {
      this._coverEval = coverEvaluator;
      this._weaponCtrl = weaponCtrl;
      this._ordnance = ordnanceMgr;
      this._comms = commsSystem;
      this._sensory = sensorySystem;
      this._ikAdapter = ikAdapter;
    }

    /**
     * 進入新戰術狀態並重設對應計時器（防狀態抖動）
     */
    _enterState(agent, newState, now, minCommitSec) {
      if (agent.state === newState) return;
      agent.prevState = agent.state;
      agent.state = newState;
      agent.stateEnterTime = now;
      agent.stateCommitUntil = now + (typeof minCommitSec === 'number' ? minCommitSec : 0.45);

      if (newState !== AI_STATES.ENGAGE_IN_COVER && newState !== AI_STATES.SUPPRESS_HOLD) {
        agent.targetPeekAmount = 0.0;
        agent.isBlindFiring = false;
      }
      if (newState !== AI_STATES.ENGAGE_IN_COVER && newState !== AI_STATES.RELOAD_COVER) {
        agent.isFiring = false;
      }
    }

    /**
     * 觸發戰術翻滾／撲倒轉移（面對手榴彈或突發重度火力壓制）
     */
    _triggerCombatRoll(agent, escapeDirX, escapeDirZ, now, envAdapter) {
      const loc = AI_CONFIG.locomotion;
      const rollCd = loc.rollCooldown || 3.40;
      if ((now - (agent.lastRollTime || -99)) < rollCd) return false;

      let dir = GeoMath.normalizeXZ(escapeDirX, escapeDirZ);
      if (dir.len < 0.05) {
        const right = GeoMath.yawToRightXZ(agent.yaw);
        const side = Math.random() < 0.5 ? 1 : -1;
        dir = { x: right.x * side, z: right.z * side };
      }

      // 驗證翻滾落點可通行；若受阻改試相反側向
      const rollDist = (loc.rollSpeed || 5.15) * (loc.rollDuration || 0.62) * 0.72;
      if (envAdapter && !envAdapter.isPointWalkable(agent.position.x + dir.x * rollDist, agent.position.z + dir.z * rollDist, 0.45)) {
        const altX = -dir.x;
        const altZ = -dir.z;
        if (envAdapter.isPointWalkable(agent.position.x + altX * rollDist, agent.position.z + altZ * rollDist, 0.45)) {
          dir.x = altX;
          dir.z = altZ;
        } else {
          return false;
        }
      }

      agent.rollTimer = loc.rollDuration || 0.62;
      agent.rollTotalDuration = agent.rollTimer;
      agent.rollDir = { x: dir.x, z: dir.z };
      agent.lastRollTime = now;
      agent.isCrouching = true;
      agent.isFiring = false;
      agent.isBlindFiring = false;
      agent.targetPeekAmount = 0.0;
      this._coverEval.releaseReservation(agent.id);
      agent.currentCover = null;

      this._enterState(agent, AI_STATES.COMBAT_ROLL, now, agent.rollTimer);
      if (this._comms) {
        this._comms.callout(agent, 'TAKING_FIRE', now);
      }
      return true;
    }

    /**
     * 單兵決策主迴圈：每幀輸出移動目標、預期速度檔位、朝向意圖、蹲姿/探頭與開火決策
     */
    evaluateAndStep(agent, dt, now, ctx) {
      const targetInfo = ctx.targetInfo;
      const envAdapter = ctx.envAdapter;
      const allAgents = ctx.allAgents;
      const loc = AI_CONFIG.locomotion;
      const profile = this._weaponCtrl.getProfile(agent.weaponType);

      // 預設本幀指令（由後續狀態覆寫）
      agent.desiredMoveDir.x = 0.0;
      agent.desiredMoveDir.z = 0.0;
      agent.desiredMoveSpeed = 0.0;
      agent.desiredLookPos = null;
      agent.forceAimWhileMoving = false;
      agent.isCrabStrafing = false;

      // 壓制值自然衰退（縮在掩體後衰退更快）
      const suppressDecay = (agent.state === AI_STATES.ENGAGE_IN_COVER && agent.coverSubstate === COVER_SUBSTATES.HIDDEN) ? 0.34 : 0.16;
      agent.suppression = Math.max(0.0, (agent.suppression || 0.0) - suppressDecay * dt);

      // -----------------------------------------------------------------------
      // 優先級 1：正在執行戰術翻滾（不可中斷直到翻滾完成）
      // -----------------------------------------------------------------------
      if (agent.rollTimer > 0.0) {
        agent.rollTimer = Math.max(0.0, agent.rollTimer - dt);
        agent.desiredMoveDir.x = agent.rollDir.x;
        agent.desiredMoveDir.z = agent.rollDir.z;
        agent.desiredMoveSpeed = loc.rollSpeed || 5.15;
        agent.isCrouching = true;
        agent.isFiring = false;
        if (agent.rollTimer <= 0.0) {
          // 翻滾落地後立刻評估尋找新掩體
          this._enterState(agent, AI_STATES.MOVE_TO_COVER, now, 0.25);
        }
        return;
      }

      // -----------------------------------------------------------------------
      // 優先級 2：手榴彈威脅（果斷翻滾或緊急衝刺脫離爆炸半徑）
      // -----------------------------------------------------------------------
      const nadeAlert = this._ordnance.findNearestGrenadeThreat(agent, now);
      if (nadeAlert) {
        const threatPos = nadeAlert.threat.position;
        const away = GeoMath.normalizeXZ(agent.position.x - threatPos.x, agent.position.z - threatPos.z);

        // 極近距離或引信將盡：立刻戰術翻滾撲倒逃離
        if (nadeAlert.dist < 4.8 || (nadeAlert.threat.fuseRemaining || 2.0) < 1.05) {
          if (this._triggerCombatRoll(agent, away.x, away.z, now, envAdapter)) {
            return;
          }
        }

        this._enterState(agent, AI_STATES.EVADE_GRENADE, now, 0.55);
        this._coverEval.releaseReservation(agent.id);
        agent.currentCover = null;
        agent.isCrouching = false;
        agent.isFiring = false;
        const steered = envAdapter ? envAdapter.steerAroundObstacles(agent.position, away.x, away.z, 1.8) : away;
        agent.desiredMoveDir.x = steered.x;
        agent.desiredMoveDir.z = steered.z;
        agent.desiredMoveSpeed = loc.evadeSprintSpeed || 4.35;
        agent.desiredLookPos = { x: agent.position.x + steered.x * 5.0, y: agent.position.y + 1.5, z: agent.position.z + steered.z * 5.0 };
        return;
      }

      // -----------------------------------------------------------------------
      // 優先級 3：小隊指派的投擲物前搖與投擲執行（提供玩家公平反制窗口）
      // -----------------------------------------------------------------------
      if (agent.pendingOrdnance) {
        this._enterState(agent, AI_STATES.THROW_ORDNANCE, now, 0.2);
        const ord = agent.pendingOrdnance;
        agent.desiredLookPos = ord.targetPos;
        agent.forceAimWhileMoving = true;
        agent.isFiring = false;
        agent.isCrouching = false;
        agent.targetPeekAmount = 0.35;

        // 觸發 27-IK 投擲手勢（僅於前搖開始觸發一次）
        if (!ord._gestureTriggered) {
          ord._gestureTriggered = true;
          if (this._ikAdapter && typeof this._ikAdapter.triggerGesture === 'function') {
            const gest = (GESTURE_TYPES && GESTURE_TYPES.THROW_GRENADE) ? GESTURE_TYPES.THROW_GRENADE : 'throw_grenade';
            this._ikAdapter.triggerGesture(agent.id, gest, Math.max(0.75, ord.windupTimer + 0.25));
          }
        }

        ord.windupTimer -= dt;
        if (ord.windupTimer <= 0.0) {
          this._ordnance.spawnEnemyOrdnance(agent, ord.type, ord.targetPos, now);
          agent.pendingOrdnance = null;
          this._enterState(agent, agent.currentCover ? AI_STATES.ENGAGE_IN_COVER : AI_STATES.MOVE_TO_COVER, now, 0.35);
        }
        return;
      }

      // 取得當前最高優先級威脅情報（直接目擊 > 記憶中的最後已知位置 LKP > 聲音調查點）
      const mem = agent.memory || {};
      const playerAlive = !!(targetInfo && targetInfo.alive);
      const hasDirectSight = !!(playerAlive && agent.hasVisualTarget && targetInfo.position);
      const lkp = hasDirectSight
        ? targetInfo.position
        : (mem.lastKnownPos && mem.lkpConfidence > 0.12 ? mem.lastKnownPos : null);
      const alertLevel = agent.alertLevel || 0.0;

      // -----------------------------------------------------------------------
      // 優先級 4：無戰鬥威脅 → 巡邏或聲學／LKP 路線搜索
      // -----------------------------------------------------------------------
      if (!playerAlive || (!hasDirectSight && !lkp && alertLevel < 0.32)) {
        this._stepPatrolState(agent, dt, now, envAdapter);
        return;
      }

      // 脫離視線但仍有 LKP 或警戒值：不失憶，沿預判逃離路線執行戰術搜索
      if (!hasDirectSight && lkp && (now - (mem.lastSeenTime || -99)) > 3.8 && agent.squadRole !== (SQUAD_ROLES.SUPPRESSOR || 'suppressor')) {
        this._stepInvestigateSearchState(agent, lkp, dt, now, envAdapter);
        return;
      }

      const threatPos = lkp || (targetInfo && targetInfo.position) || agent.position;
      const distToThreat = GeoMath.distXZ(agent.position.x, agent.position.z, threatPos.x, threatPos.z);

      // -----------------------------------------------------------------------
      // 優先級 5：暴露空地且突遭重度火力壓制 → 翻滾閃避至側翼
      // -----------------------------------------------------------------------
      if (!agent.currentCover && agent.suppression > 0.78 && hasDirectSight) {
        const right = GeoMath.yawToRightXZ(GeoMath.directionToYaw(threatPos.x - agent.position.x, threatPos.z - agent.position.z));
        const side = (agent.idNum % 2 === 0) ? 1 : -1;
        if (this._triggerCombatRoll(agent, right.x * side, right.z * side, now, envAdapter)) {
          return;
        }
      }

      // -----------------------------------------------------------------------
      // 優先級 6：正在換彈時，有掩體就縮回，沒掩體先緊急衝刺找掩體
      // -----------------------------------------------------------------------
      if (agent.isReloading || agent.ammo <= 0) {
        if (!agent.isReloading) {
          this._weaponCtrl.startReload(agent, now);
        }
        this._weaponCtrl.stepReload(agent, dt);
        this._enterState(agent, AI_STATES.RELOAD_COVER, now, 0.35);

        if (agent.currentCover) {
          const distToCov = GeoMath.distXZ(agent.position.x, agent.position.z, agent.currentCover.x, agent.currentCover.z);
          if (distToCov > 0.55) {
            this._moveTowardsPoint(agent, agent.currentCover, loc.combatSprintSpeed || 3.65, envAdapter);
            agent.isCrouching = false;
          } else {
            agent.isCrouching = true;
            agent.desiredLookPos = threatPos;
          }
        } else {
          // 邊換彈邊尋找最近掩體或橫向規避
          this._tryAcquireCover(agent, threatPos, { preferCloser: true }, envAdapter, now);
          if (agent.targetCover) {
            this._moveTowardsPoint(agent, agent.targetCover, loc.combatSprintSpeed || 3.65, envAdapter);
          } else {
            const away = GeoMath.normalizeXZ(agent.position.x - threatPos.x, agent.position.z - threatPos.z);
            this._moveTowardsDir(agent, away.x, away.z, loc.combatSprintSpeed || 3.65, envAdapter);
          }
        }
        return;
      }

      // -----------------------------------------------------------------------
      // 優先級 7：小隊角色協同執行（包抄組 / 火力壓制組 / 突擊掩護組）
      // -----------------------------------------------------------------------
      const role = agent.squadRole || (SQUAD_ROLES.ASSAULTER || 'assaulter');
      const ROLE_FLANKER = SQUAD_ROLES.FLANKER || 'flanker';
      const ROLE_SUPPRESSOR = SQUAD_ROLES.SUPPRESSOR || 'suppressor';

      // A. 包抄組：沿側翼迂迴路線機動，到達側翼後突襲
      if (role === ROLE_FLANKER && Array.isArray(agent.flankRoute) && agent.flankRoute.length > 0) {
        this._stepFlankManeuverState(agent, threatPos, hasDirectSight, distToThreat, dt, now, envAdapter, allAgents);
        return;
      }

      // B. 火力壓制組：優先佔據掩體並對目標／LKP 持續火力壓制，掩護包抄隊友
      if (role === ROLE_SUPPRESSOR) {
        this._stepSuppressorState(agent, threatPos, hasDirectSight, distToThreat, dt, now, envAdapter, allAgents);
        return;
      }

      // C. 一般戰術步兵／突擊組：動態評估掩體有效性、武器最佳射程與橫向戰術併步
      this._stepGeneralCombatState(agent, threatPos, hasDirectSight, distToThreat, profile, dt, now, envAdapter, allAgents);
    }

    _stepPatrolState(agent, dt, now, envAdapter) {
      this._enterState(agent, AI_STATES.PATROL, now, 0.4);
      agent.isCrouching = false;
      agent.isFiring = false;
      agent.targetPeekAmount = 0.0;

      const wps = agent.patrolWaypoints;
      if (!Array.isArray(wps) || wps.length === 0) return;

      const idx = (agent.patrolIndex || 0) % wps.length;
      const wp = wps[idx];
      const dist = GeoMath.distXZ(agent.position.x, agent.position.z, wp.x, wp.z);

      if (dist < 1.15) {
        agent.patrolWaitTimer = (agent.patrolWaitTimer || 0.0) - dt;
        if (agent.patrolWaitTimer <= 0.0) {
          agent.patrolIndex = (idx + 1) % wps.length;
          agent.patrolWaitTimer = GeoMath.randRange(1.4, 3.2);
        }
        // 原地左右警戒掃描
        const scanYaw = agent.yaw + Math.sin(now * 0.9 + agent.idNum) * 0.65;
        const fwd = GeoMath.yawToForwardXZ(scanYaw);
        agent.desiredLookPos = { x: agent.position.x + fwd.x * 8.0, y: agent.position.y + 1.5, z: agent.position.z + fwd.z * 8.0 };
      } else {
        // 巡邏步速 1.55 <= 2.25，對齊 27_enemy_upper_lower_ik 穩定走路端槍姿態
        this._moveTowardsPoint(agent, wp, AI_CONFIG.locomotion.patrolWalkSpeed || 1.55, envAdapter);
        agent.desiredLookPos = { x: wp.x, y: agent.position.y + 1.5, z: wp.z };
      }
    }

    _stepInvestigateSearchState(agent, lkp, dt, now, envAdapter) {
      this._enterState(agent, AI_STATES.INVESTIGATE_SEARCH, now, 0.8);
      agent.isCrouching = false;
      agent.isFiring = false;
      agent.forceAimWhileMoving = true;

      // 建立預判搜索路徑（包含 LKP 與玩家最後移動向量延伸點）
      if (!Array.isArray(agent.searchRoute) || agent.searchRoute.length === 0) {
        if (this._sensory && typeof this._sensory.buildPredictedSearchRoute === 'function') {
          agent.searchRoute = this._sensory.buildPredictedSearchRoute(agent.memory, envAdapter);
        } else {
          agent.searchRoute = [{ x: lkp.x, y: lkp.y || 0.0, z: lkp.z }];
        }
        agent.searchRouteIndex = 0;
        if (this._comms) {
          this._comms.callout(agent, 'SEARCHING_LKP', now);
        }
      }

      const targetWp = agent.searchRoute[agent.searchRouteIndex] || lkp;
      const dist = GeoMath.distXZ(agent.position.x, agent.position.z, targetWp.x, targetWp.z);

      if (dist < 1.35) {
        agent.searchPauseTimer = (agent.searchPauseTimer || 0.0) - dt;
        // 到達檢查點後清角掃描（左看右看）
        const sweep = Math.sin(now * 2.1 + agent.idNum) * 0.95;
        const lookYaw = agent.yaw + sweep;
        const fwd = GeoMath.yawToForwardXZ(lookYaw);
        agent.desiredLookPos = { x: agent.position.x + fwd.x * 10.0, y: agent.position.y + 1.48, z: agent.position.z + fwd.z * 10.0 };

        if (agent.searchPauseTimer <= 0.0) {
          agent.searchRouteIndex = (agent.searchRouteIndex || 0) + 1;
          agent.searchPauseTimer = GeoMath.randRange(1.1, 2.0);
          if (agent.searchRouteIndex >= agent.searchRoute.length) {
            // 搜索完畢仍未發現，逐步降低記憶置信度回到巡邏
            agent.searchRoute = [];
            if (agent.memory) agent.memory.lkpConfidence = 0.0;
            agent.alertLevel = Math.max(0.0, (agent.alertLevel || 0.0) - 0.55);
            if (this._comms) this._comms.callout(agent, 'AREA_CLEAR', now);
          }
        }
      } else {
        // 搜索步速 1.82 <= 2.25，確保 27-IK 維持舉槍瞄準清角步態
        this._moveTowardsPoint(agent, targetWp, AI_CONFIG.locomotion.searchWalkSpeed || 1.82, envAdapter);
        agent.desiredLookPos = { x: targetWp.x, y: (targetWp.y || 0.0) + 1.45, z: targetWp.z };
      }
    }

    _stepFlankManeuverState(agent, threatPos, hasDirectSight, distToThreat, dt, now, envAdapter, allAgents) {
      this._enterState(agent, AI_STATES.FLANK_MANEUVER, now, 0.75);
      const loc = AI_CONFIG.locomotion;

      // 若半途已於極近距離正面撞見玩家，立即開火並結合橫向戰術併步
      if (hasDirectSight && distToThreat < 10.5) {
        agent.desiredLookPos = threatPos;
        agent.forceAimWhileMoving = true;
        this._setCrabStrafeIntent(agent, threatPos, (agent.flankSide || 1), loc.crabStrafeSpeed || 1.78, envAdapter);
        this._weaponCtrl.tryFireAt(agent, threatPos, {
          isSuppressive: false,
          isBlindFire: false,
          hasDirectSight: true
        }, dt, now, envAdapter, allAgents);
        return;
      }

      const wp = agent.flankRoute[0];
      const distWp = GeoMath.distXZ(agent.position.x, agent.position.z, wp.x, wp.z);

      if (distWp < 1.85) {
        agent.flankRoute.shift();
        if (agent.flankRoute.length === 0) {
          // 抵達側翼突襲位置，尋找就近側翼掩體並立即開火
          this._tryAcquireCover(agent, threatPos, { preferFlankAngle: true }, envAdapter, now);
          this._enterState(agent, agent.targetCover ? AI_STATES.MOVE_TO_COVER : AI_STATES.TACTICAL_STRAFE, now, 0.45);
          return;
        }
      }

      // 迂迴奔跑（speed = 3.65 >= 3.15 觸發 27-IK 低姿斜向奔跑持槍）
      const sprintSpeed = (hasDirectSight && distToThreat < 16.0)
        ? (loc.tacticalAdvanceSpeed || 1.98)
        : (loc.combatSprintSpeed || 3.65);

      this._moveTowardsPoint(agent, wp, sprintSpeed, envAdapter);
      agent.isCrouching = false;

      if (sprintSpeed <= 2.20 && hasDirectSight) {
        agent.desiredLookPos = threatPos;
        agent.forceAimWhileMoving = true;
        this._weaponCtrl.tryFireAt(agent, threatPos, {
          isSuppressive: false,
          hasDirectSight: true
        }, dt, now, envAdapter, allAgents);
      } else {
        agent.desiredLookPos = { x: wp.x, y: agent.position.y + 1.5, z: wp.z };
        agent.isFiring = false;
      }
    }

    _stepSuppressorState(agent, threatPos, hasDirectSight, distToThreat, dt, now, envAdapter, allAgents) {
      const loc = AI_CONFIG.locomotion;
      const dangers = this._ordnance.getAllActiveDangerZones();

      // 檢查現有掩體是否仍有效
      if (agent.currentCover && !this._coverEval.isCoverStillValid(agent.currentCover, threatPos, dangers, envAdapter)) {
        this._coverEval.releaseReservation(agent.id);
        agent.currentCover = null;
      }

      // 沒有掩體就優先尋找具射界的掩體
      if (!agent.currentCover) {
        if (!agent.targetCover || (now - (agent.lastCoverSearchTime || -99)) > 1.8) {
          this._tryAcquireCover(agent, threatPos, { preferHighFireAngle: true }, envAdapter, now);
        }
        if (agent.targetCover) {
          const distCov = GeoMath.distXZ(agent.position.x, agent.position.z, agent.targetCover.x, agent.targetCover.z);
          if (distCov < 0.72) {
            agent.currentCover = agent.targetCover;
            agent.targetCover = null;
            agent.coverSubstate = COVER_SUBSTATES.PEEK_AIM;
            agent.coverSubstateTimer = GeoMath.randRange(1.6, 2.4);
          } else {
            this._enterState(agent, AI_STATES.MOVE_TO_COVER, now, 0.5);
            this._moveTowardsPoint(agent, agent.targetCover, loc.combatSprintSpeed || 3.65, envAdapter);
            agent.desiredLookPos = distCov < 4.0 ? threatPos : agent.targetCover;
            return;
          }
        }
      }

      this._enterState(agent, AI_STATES.SUPPRESS_HOLD, now, 0.8);
      agent.desiredLookPos = threatPos;
      agent.forceAimWhileMoving = true;

      if (agent.currentCover) {
        this._weaponCtrl.stepCoverCombatCycle(agent, threatPos, hasDirectSight, true, dt, now, envAdapter, allAgents);
      } else {
        // 無掩體時採取半蹲穩定射擊姿態持續壓制
        agent.isCrouching = distToThreat > 12.0;
        this._weaponCtrl.tryFireAt(agent, threatPos, {
          isSuppressive: true,
          isBlindFire: false,
          hasDirectSight: hasDirectSight
        }, dt, now, envAdapter, allAgents);
      }
    }

    _stepGeneralCombatState(agent, threatPos, hasDirectSight, distToThreat, profile, dt, now, envAdapter, allAgents) {
      const loc = AI_CONFIG.locomotion;
      const dangers = this._ordnance.getAllActiveDangerZones();

      // 檢查已就位掩體是否被側翼繞破或過於偏離武器最佳射程
      if (agent.currentCover) {
        const stillValid = this._coverEval.isCoverStillValid(agent.currentCover, threatPos, dangers, envAdapter);
        const tooFarForWeapon = distToThreat > (profile.optimalRangeMax * 1.28);
        const tooCloseFlanked = distToThreat < 4.5 && hasDirectSight;
        if (!stillValid || tooFarForWeapon || tooCloseFlanked) {
          this._coverEval.releaseReservation(agent.id);
          agent.currentCover = null;
          agent.targetCover = null;
        }
      }

      // 已在掩體中：執行探頭點射／盲射／縮回微循環
      if (agent.currentCover) {
        this._enterState(agent, AI_STATES.ENGAGE_IN_COVER, now, 0.65);
        agent.desiredLookPos = threatPos;
        agent.forceAimWhileMoving = true;

        // 微調站位確保貼緊掩體點
        const drift = GeoMath.distXZ(agent.position.x, agent.position.z, agent.currentCover.x, agent.currentCover.z);
        if (drift > 0.65) {
          this._moveTowardsPoint(agent, agent.currentCover, loc.crouchMoveSpeed || 1.32, envAdapter);
        }

        this._weaponCtrl.stepCoverCombatCycle(agent, threatPos, hasDirectSight, false, dt, now, envAdapter, allAgents);
        return;
      }

      // 嘗試尋找新掩體（節流避免每幀掃描）
      if (!agent.targetCover && (now - (agent.lastCoverSearchTime || -99)) > 1.35) {
        this._tryAcquireCover(agent, threatPos, {
          preferredDistMin: profile.optimalRangeMin,
          preferredDistMax: profile.optimalRangeMax
        }, envAdapter, now);
      }

      // 奔跑轉移至目標掩體
      if (agent.targetCover) {
        const distCov = GeoMath.distXZ(agent.position.x, agent.position.z, agent.targetCover.x, agent.targetCover.z);
        if (distCov < 0.72) {
          agent.currentCover = agent.targetCover;
          agent.targetCover = null;
          agent.coverSubstate = COVER_SUBSTATES.HIDDEN;
          agent.coverSubstateTimer = GeoMath.randRange(0.28, 0.55);
          this._enterState(agent, AI_STATES.ENGAGE_IN_COVER, now, 0.6);
          return;
        }

        this._enterState(agent, AI_STATES.MOVE_TO_COVER, now, 0.55);
        const speed = distCov > 3.2 ? (loc.combatSprintSpeed || 3.65) : (loc.tacticalAdvanceSpeed || 1.98);
        this._moveTowardsPoint(agent, agent.targetCover, speed, envAdapter);
        agent.isCrouching = false;

        if (speed <= 2.20 && hasDirectSight) {
          agent.desiredLookPos = threatPos;
          agent.forceAimWhileMoving = true;
          this._weaponCtrl.tryFireAt(agent, threatPos, {
            isSuppressive: false,
            hasDirectSight: true
          }, dt, now, envAdapter, allAgents);
        } else {
          agent.desiredLookPos = { x: agent.targetCover.x, y: agent.position.y + 1.5, z: agent.targetCover.z };
          agent.isFiring = false;
        }
        return;
      }

      // 無可用掩體：依武器射程決定戒備推進或純橫向戰術併步（精準觸發 27 Gather-First）
      agent.desiredLookPos = threatPos;
      agent.forceAimWhileMoving = true;

      if (distToThreat > profile.optimalRangeMax) {
        this._enterState(agent, AI_STATES.ADVANCE_TACTICAL, now, 0.65);
        this._moveTowardsPoint(agent, threatPos, loc.tacticalAdvanceSpeed || 1.98, envAdapter);
        agent.isCrouching = false;
      } else {
        this._enterState(agent, AI_STATES.TACTICAL_STRAFE, now, 0.75);
        agent.strafeFlipTimer = (agent.strafeFlipTimer || 0.0) - dt;
        if (agent.strafeFlipTimer <= 0.0) {
          agent.strafeDir = (agent.strafeDir || 1) * -1;
          agent.strafeFlipTimer = GeoMath.randRange(1.4, 2.8);
        }
        this._setCrabStrafeIntent(agent, threatPos, agent.strafeDir || 1, loc.crabStrafeSpeed || 1.78, envAdapter);
        agent.isCrouching = false;
      }

      if (hasDirectSight) {
        this._weaponCtrl.tryFireAt(agent, threatPos, {
          isSuppressive: false,
          hasDirectSight: true
        }, dt, now, envAdapter, allAgents);
      }
    }

    _tryAcquireCover(agent, threatPos, options, envAdapter, now) {
      agent.lastCoverSearchTime = now;
      const dangers = this._ordnance.getAllActiveDangerZones();
      const best = this._coverEval.findBestCover(agent, threatPos, options || {}, envAdapter, dangers, now);
      if (best) {
        this._coverEval.reserveCover(agent.id, best, now);
        agent.targetCover = best;
        if (this._comms && agent.state !== AI_STATES.MOVE_TO_COVER) {
          this._comms.callout(agent, 'MOVING_TO_COVER', now);
        }
      }
    }

    _moveTowardsPoint(agent, targetPt, speed, envAdapter) {
      const dx = targetPt.x - agent.position.x;
      const dz = targetPt.z - agent.position.z;
      this._moveTowardsDir(agent, dx, dz, speed, envAdapter);
    }

    _moveTowardsDir(agent, dx, dz, speed, envAdapter) {
      const steered = envAdapter
        ? envAdapter.steerAroundObstacles(agent.position, dx, dz, 1.45)
        : GeoMath.normalizeXZ(dx, dz);
      agent.desiredMoveDir.x = steered.x;
      agent.desiredMoveDir.z = steered.z;
      agent.desiredMoveSpeed = speed;
    }

    /**
     * 設定純橫向移動向量（面向目標、垂直於視線橫移），以穩定觸發 27_enemy_upper_lower_ik 的 Gather-First 併步步態
     */
    _setCrabStrafeIntent(agent, threatPos, sideSign, speed, envAdapter) {
      const toThreat = GeoMath.normalizeXZ(threatPos.x - agent.position.x, threatPos.z - agent.position.z);
      const side = sideSign >= 0 ? 1.0 : -1.0;
      const sx = -toThreat.z * side;
      const sz = toThreat.x * side;

      // 若該側撞牆則立刻反轉併步方向
      const probeX = agent.position.x + sx * 1.15;
      const probeZ = agent.position.z + sz * 1.15;
      let finalX = sx;
      let finalZ = sz;
      if (envAdapter && !envAdapter.isPointWalkable(probeX, probeZ, 0.48)) {
        agent.strafeDir = -side;
        finalX = -sx;
        finalZ = -sz;
      }

      agent.desiredMoveDir.x = finalX;
      agent.desiredMoveDir.z = finalZ;
      agent.desiredMoveSpeed = speed;
      agent.isCrabStrafing = true;
    }
  }

  // === [PART 2 END - 請於下方直接貼上 PART 3] ===
 // === [PART 3 START - 運動學整合、27-IK 雙向橋接、代理人建構、主協調控制器與模組匯出] ===

  // ===========================================================================
  // 12. PART 3 專用安全數學與動態調度工具（零依賴衝突、容錯橋接 PART 1/2）
  // ===========================================================================
  const Part3Math = Object.freeze({
    clamp(val, minVal, maxVal) {
      if (val < minVal) return minVal;
      if (val > maxVal) return maxVal;
      return val;
    },

    lerp(a, b, t) {
      return a + (b - a) * t;
    },

    damp(current, target, lambda, dt) {
      if (dt <= 0) return current;
      const factor = 1.0 - Math.exp(-lambda * dt);
      return current + (target - current) * factor;
    },

    normalizeAngle(angle) {
      let a = angle;
      while (a > Math.PI) a -= TWO_PI;
      while (a < -Math.PI) a += TWO_PI;
      return a;
    },

    stepAngle(current, target, maxDelta) {
      const diff = this.normalizeAngle(target - current);
      if (Math.abs(diff) <= maxDelta) return target;
      return this.normalizeAngle(current + Math.sign(diff) * maxDelta);
    },

    distXZ(ax, az, bx, bz) {
      const dx = bx - ax;
      const dz = bz - az;
      return Math.sqrt(dx * dx + dz * dz);
    },

    distSqXZ(ax, az, bx, bz) {
      const dx = bx - ax;
      const dz = bz - az;
      return dx * dx + dz * dz;
    },

    normalizeXZ(x, z) {
      const lenSq = x * x + z * z;
      if (lenSq < 1e-8) return { x: 0, z: 0, len: 0 };
      const len = Math.sqrt(lenSq);
      return { x: x / len, z: z / len, len };
    },

    randRange(minVal, maxVal) {
      return minVal + Math.random() * (maxVal - minVal);
    },

    /**
     * 計算點 P 到射線 (origin + t * dir, t >= 0) 的水平最近距離（用於子彈掠過壓制判定）
     */
    pointToRayDistXZ(px, pz, ox, oz, dx, dz, maxDist) {
      const n = this.normalizeXZ(dx, dz);
      if (n.len < 1e-6) return Infinity;
      const rx = px - ox;
      const rz = pz - oz;
      const proj = rx * n.x + rz * n.z;
      if (proj < 0 || proj > maxDist) return Infinity;
      const cx = ox + n.x * proj;
      const cz = oz + n.z * proj;
      return this.distXZ(px, pz, cx, cz);
    },

    /**
     * 安全調用子系統方法：依候選方法名稱依序匹配並呼叫，確保跨段落介面穩定對接
     */
    invokeFirst(target, methodNames, args) {
      if (!target) return { called: false, result: undefined };
      for (let i = 0; i < methodNames.length; i += 1) {
        const name = methodNames[i];
        if (typeof target[name] === 'function') {
          return {
            called: true,
            result: target[name].apply(target, args || [])
          };
        }
      }
      return { called: false, result: undefined };
    }
  });

  // ===========================================================================
  // 13. 戰術兵種性格與小隊分工預設（與舊版 30 號模組性格欄位保持相容）
  // ===========================================================================
  const PERSONALITY_PRESETS = Object.freeze({
    tactician: {
      id: 'tactician',
      defaultWeapon: 'carbine',
      preferredRole: (SQUAD_ROLES && SQUAD_ROLES.POINTMAN) || 'pointman',
      coverAffinity: 0.85,
      flankAffinity: 0.55,
      suppressAffinity: 0.65,
      aggressiveness: 0.58,
      grenadeAffinity: 0.72,
      reactionMultiplier: 0.95,
      accuracyMultiplier: 1.04
    },
    flanker: {
      id: 'flanker',
      defaultWeapon: 'smg',
      preferredRole: (SQUAD_ROLES && SQUAD_ROLES.FLANKER) || 'flanker',
      coverAffinity: 0.68,
      flankAffinity: 0.95,
      suppressAffinity: 0.35,
      aggressiveness: 0.82,
      grenadeAffinity: 0.78,
      reactionMultiplier: 0.88,
      accuracyMultiplier: 0.98
    },
    aggressor: {
      id: 'aggressor',
      defaultWeapon: 'assault_rifle',
      preferredRole: (SQUAD_ROLES && SQUAD_ROLES.ASSAULTER) || 'assaulter',
      coverAffinity: 0.62,
      flankAffinity: 0.68,
      suppressAffinity: 0.55,
      aggressiveness: 0.88,
      grenadeAffinity: 0.82,
      reactionMultiplier: 0.90,
      accuracyMultiplier: 1.00
    },
    anchor: {
      id: 'anchor',
      defaultWeapon: 'lmg',
      preferredRole: (SQUAD_ROLES && SQUAD_ROLES.SUPPRESSOR) || 'suppressor',
      coverAffinity: 0.92,
      flankAffinity: 0.20,
      suppressAffinity: 0.96,
      aggressiveness: 0.42,
      grenadeAffinity: 0.52,
      reactionMultiplier: 1.02,
      accuracyMultiplier: 1.06
    }
  });

  const PERSONALITY_CYCLE = ['tactician', 'anchor', 'flanker', 'aggressor'];

  // ===========================================================================
  // 14. 物理運動與姿態整合層（精準對齊 27_enemy_upper_lower_ik (23) 步態閾值）
  // ===========================================================================
  class TacticalLocomotionIntegrator {
    constructor(options) {
      const opts = options || {};
      this._locomotionModule = opts.locomotion || null;
      this._envAdapter = opts.envAdapter || null;

      // 嚴格對應 27_enemy_upper_lower_ik (23) 的步態與橫移門檻
      this._walkToRunStart = 2.25;
      this._walkToRunEnd = 3.15;
      this._crabMinLateral = 0.16;
      this._crabLatFwdRatio = 0.35;
      this._separationRadius = 1.15;
      this._separationStrength = 2.4;
    }

    setModules(locomotionModule, envAdapter) {
      if (locomotionModule !== undefined) this._locomotionModule = locomotionModule;
      if (envAdapter !== undefined) this._envAdapter = envAdapter;
    }

    /**
     * 每幀將 AI 決策層輸出的移動與視線意圖轉化為平滑、無穿牆、符合 27-IK 步態區間的真實運動
     */
    integrate(agent, allAgents, dt, now) {
      if (!agent || !agent.alive || dt <= 0) return;

      const locCfg = (AI_CONFIG && AI_CONFIG.locomotion) || {};
      const pos = agent.position;
      const vel = agent.velocity;

      // 1. 處理戰術翻滾／緊急撲倒位移（具明確速度衰減曲線與防撞牆檢核）
      if (agent.isRolling) {
        this._integrateRoll(agent, dt, locCfg);
        this._syncSoldierTransform(agent, dt);
        return;
      }

      // 2. 計算期望水平速度向量
      let dirX = agent.desiredMoveDir ? agent.desiredMoveDir.x : 0;
      let dirZ = agent.desiredMoveDir ? agent.desiredMoveDir.z : 0;
      let targetSpeed = Number.isFinite(agent.desiredMoveSpeed) ? Math.max(0, agent.desiredMoveSpeed) : 0;

      // 閃光彈致盲時大幅降速並產生踉蹌偏移
      if (agent.blindTimer > 0) {
        targetSpeed *= 0.35;
        const wobble = Math.sin(now * 6.5 + agent.seed * 13.7) * 0.45;
        const cosW = Math.cos(wobble);
        const sinW = Math.sin(wobble);
        const rx = dirX * cosW - dirZ * sinW;
        const rz = dirX * sinW + dirZ * cosW;
        dirX = rx;
        dirZ = rz;
      }

      const normDesired = Part3Math.normalizeXZ(dirX, dirZ);
      let desiredVx = normDesired.x * targetSpeed;
      let desiredVz = normDesired.z * targetSpeed;

      // 3. 施加小隊同伴軟性分離力（避免多人擠在同一掩體角或互相穿模）
      if (allAgents && allAgents.length > 1) {
        let sepX = 0;
        let sepZ = 0;
        for (let i = 0; i < allAgents.length; i += 1) {
          const other = allAgents[i];
          if (!other || !other.alive || other.id === agent.id) continue;
          const dx = pos.x - other.position.x;
          const dz = pos.z - other.position.z;
          const distSq = dx * dx + dz * dz;
          if (distSq > 1e-5 && distSq < this._separationRadius * this._separationRadius) {
            const dist = Math.sqrt(distSq);
            const push = (1.0 - dist / this._separationRadius) * this._separationStrength;
            sepX += (dx / dist) * push;
            sepZ += (dz / dist) * push;
          }
        }
        desiredVx += sepX;
        desiredVz += sepZ;
      }

      // 4. 針對 27_enemy_upper_lower_ik 步態閾值進行速度走廊鎖定（避免在 2.25~3.15 之間抖動切換）
      const rawSpeed = Math.sqrt(desiredVx * desiredVx + desiredVz * desiredVz);
      if (rawSpeed > 1e-4) {
        let clampedSpeed = rawSpeed;
        const isSprintingState =
          agent.state === AI_STATES.MOVE_TO_COVER ||
          agent.state === AI_STATES.FLANK_MANEUVER ||
          agent.state === AI_STATES.EVADE_ORDNANCE ||
          agent.state === AI_STATES.RETREAT_COVER;

        if (agent.isCrouching) {
          const maxCrouch = locCfg.crouchMoveSpeed || 1.32;
          clampedSpeed = Math.min(clampedSpeed, maxCrouch);
        } else if (agent.isCrabStrafing) {
          // 確保橫向戰術併步落在 27 號模組 Gather-First 最佳表現速度區間（<= 2.15）
          const maxCrab = Math.min(locCfg.crabStrafeSpeed || 1.78, this._walkToRunStart - 0.12);
          clampedSpeed = Math.min(clampedSpeed, maxCrab);
        } else if (agent.forceAimWhileMoving && !isSprintingState) {
          // 戒備推進舉槍狀態嚴格壓在 walkToRunStartSpeed (2.25) 以下，防止觸發低姿奔跑持槍
          clampedSpeed = Math.min(clampedSpeed, this._walkToRunStart - 0.10);
        } else if (isSprintingState && targetSpeed >= this._walkToRunEnd) {
          // 掩體轉移與包抄衝刺確保跨過 walkToRunEndSpeed (3.15)，穩定觸發奔跑斜向持槍
          const maxSprint = locCfg.evadeSprintSpeed || 4.35;
          clampedSpeed = Part3Math.clamp(clampedSpeed, this._walkToRunEnd + 0.08, maxSprint);
        }

        const scale = clampedSpeed / rawSpeed;
        desiredVx *= scale;
        desiredVz *= scale;
      }

      // 5. 真實加速度／煞車阻尼平滑
      const accelLambda = rawSpeed > 0.05 ? (agent.isCrouching ? 7.5 : 9.2) : 12.0;
      vel.x = Part3Math.damp(vel.x, desiredVx, accelLambda, dt);
      vel.z = Part3Math.damp(vel.z, desiredVz, accelLambda, dt);
      if (Math.abs(vel.x) < 0.015 && Math.abs(desiredVx) < 0.015) vel.x = 0;
      if (Math.abs(vel.z) < 0.015 && Math.abs(desiredVz) < 0.015) vel.z = 0;

      // 6. 執行障礙物安全步進與牆體切線滑行（分軸嘗試，避免卡角）
      this._moveWithSlideCollision(agent, vel.x * dt, vel.z * dt);

      // 7. 計算朝向 Yaw（結合瞄準威脅、掩體方向與奔跑速度向量）
      this._updateOrientation(agent, dt);

      // 8. 計算相對於角色朝向的局部前進／橫移分量（直接提供 27-IK 步態與 Crab Strafe 判讀）
      const forwardX = Math.sin(agent.yaw);
      const forwardZ = Math.cos(agent.yaw);
      const rightX = Math.cos(agent.yaw);
      const rightZ = -Math.sin(agent.yaw);

      const fwdSpeed = vel.x * forwardX + vel.z * forwardZ;
      const latSpeed = vel.x * rightX + vel.z * rightZ;
      const horizSpeed = Math.sqrt(vel.x * vel.x + vel.z * vel.z);

      agent.forwardSpeed = fwdSpeed;
      agent.lateralSpeed = latSpeed;
      agent.horizontalSpeed = horizSpeed;
      agent.isMoving = horizSpeed > 0.08;
      agent.isSprinting = !agent.isCrouching && horizSpeed >= this._walkToRunEnd - 0.05;

      // 精準驗證是否處於 27-IK 的純橫向併步區間
      agent.crabGaitActive =
        !agent.isSprinting &&
        Math.abs(latSpeed) >= this._crabMinLateral &&
        Math.abs(latSpeed) >= Math.abs(fwdSpeed) * this._crabLatFwdRatio;

      // 9. 平滑蹲姿與探頭權重
      const targetCrouch = agent.isCrouching ? 1.0 : 0.0;
      agent.crouchWeight = Part3Math.damp(agent.crouchWeight || 0, targetCrouch, 9.5, dt);

      const targetPeekWeight =
        agent.coverSubstate === COVER_SUBSTATES.PEEK_LEFT ||
        agent.coverSubstate === COVER_SUBSTATES.PEEK_RIGHT ||
        agent.coverSubstate === COVER_SUBSTATES.PEEK_OVER
          ? 1.0
          : 0.0;
      agent.peekWeight = Part3Math.damp(agent.peekWeight || 0, targetPeekWeight, 10.5, dt);

      // 10. 寫回 3D 士兵實體與相容外部 Locomotion 模組
      this._syncSoldierTransform(agent, dt);
    }

    _integrateRoll(agent, dt, locCfg) {
      agent.rollDuration = agent.rollDuration || 0.58;
      agent.rollElapsed = (agent.rollElapsed || 0) + dt;
      const progress = Part3Math.clamp(agent.rollElapsed / agent.rollDuration, 0, 1);
      agent.rollProgress = progress;

      // 前段爆發翻滾、後段收勢起身的速度鐘形曲線
      const speedCurve = Math.sin(progress * Math.PI * 0.85 + 0.15);
      const baseRollSpeed = locCfg.rollSpeed || 5.15;
      const curSpeed = baseRollSpeed * Part3Math.clamp(speedCurve, 0.25, 1.0);

      const rx = agent.rollDir ? agent.rollDir.x : Math.sin(agent.yaw);
      const rz = agent.rollDir ? agent.rollDir.z : Math.cos(agent.yaw);
      const norm = Part3Math.normalizeXZ(rx, rz);

      agent.velocity.x = norm.x * curSpeed;
      agent.velocity.z = norm.z * curSpeed;
      agent.horizontalSpeed = curSpeed;
      agent.isCrouching = true;
      agent.crouchWeight = Part3Math.damp(agent.crouchWeight || 0.8, 1.0, 14.0, dt);

      this._moveWithSlideCollision(agent, agent.velocity.x * dt, agent.velocity.z * dt);

      if (norm.len > 0.01) {
        const targetYaw = Math.atan2(norm.x, norm.z);
        agent.yaw = Part3Math.stepAngle(agent.yaw, targetYaw, 12.0 * dt);
      }

      if (progress >= 1.0) {
        agent.isRolling = false;
        agent.rollElapsed = 0;
        agent.rollProgress = 0;
        agent.velocity.x *= 0.35;
        agent.velocity.z *= 0.35;
      }
    }

    _moveWithSlideCollision(agent, stepX, stepZ) {
      const pos = agent.position;
      const radius = 0.44;
      const env = this._envAdapter;

      if (!env || typeof env.isPointWalkable !== 'function') {
        pos.x += stepX;
        pos.z += stepZ;
        this._snapGroundHeight(agent);
        return;
      }

      const nextX = pos.x + stepX;
      const nextZ = pos.z + stepZ;

      if (env.isPointWalkable(nextX, nextZ, radius)) {
        pos.x = nextX;
        pos.z = nextZ;
      } else {
        // 嘗試 X 軸單獨滑行
        if (Math.abs(stepX) > 1e-5 && env.isPointWalkable(nextX, pos.z, radius)) {
          pos.x = nextX;
          agent.velocity.z *= 0.2;
        } else if (Math.abs(stepZ) > 1e-5 && env.isPointWalkable(pos.x, nextZ, radius)) {
          // 嘗試 Z 軸單獨滑行
          pos.z = nextZ;
          agent.velocity.x *= 0.2;
        } else {
          // 完全阻擋：消除法向速度，避免持續頂牆抖動
          agent.velocity.x *= 0.1;
          agent.velocity.z *= 0.1;
        }
      }

      this._snapGroundHeight(agent);
    }

    _snapGroundHeight(agent) {
      const env = this._envAdapter;
      if (env && typeof env.getGroundHeight === 'function') {
        const h = env.getGroundHeight(agent.position.x, agent.position.z, agent.position.y);
        if (Number.isFinite(h)) {
          agent.position.y = h;
        }
      } else if (agent.soldier && agent.soldier.position && Number.isFinite(agent.soldier.position.y)) {
        if (!Number.isFinite(agent.position.y)) {
          agent.position.y = agent.soldier.position.y;
        }
      }
    }

    _updateOrientation(agent, dt) {
      const vel = agent.velocity;
      const speed = Math.sqrt(vel.x * vel.x + vel.z * vel.z);
      const isPureSprint =
        !agent.forceAimWhileMoving &&
        !agent.isCrabStrafing &&
        speed >= this._walkToRunEnd - 0.1;

      let targetYaw = agent.yaw;

      if (isPureSprint && speed > 0.25) {
        // 全力衝刺或包抄奔跑時朝向移動方向，配合 27-IK 的低姿衝刺步態
        targetYaw = Math.atan2(vel.x, vel.z);
      } else if (agent.desiredLookPos) {
        const dx = agent.desiredLookPos.x - agent.position.x;
        const dz = agent.desiredLookPos.z - agent.position.z;
        if (dx * dx + dz * dz > 0.0025) {
          targetYaw = Math.atan2(dx, dz);
        }
      } else if (speed > 0.12) {
        targetYaw = Math.atan2(vel.x, vel.z);
      }

      // 閃光彈致盲時轉向遲緩且小幅左右擺動
      const turnRate = agent.blindTimer > 0 ? 2.4 : (isPureSprint ? 7.8 : 10.5);
      agent.desiredYaw = targetYaw;
      agent.yaw = Part3Math.stepAngle(agent.yaw, targetYaw, turnRate * dt);

      // 計算瞄準俯仰角（Pitch），供 27-IK 上半身脊椎與槍口指向
      if (agent.desiredLookPos) {
        const eyeY = agent.position.y + (agent.isCrouching ? 1.05 : 1.56);
        const targetY = Number.isFinite(agent.desiredLookPos.y)
          ? agent.desiredLookPos.y
          : agent.position.y + 1.45;
        const horizDist = Math.max(0.25, Part3Math.distXZ(
          agent.position.x,
          agent.position.z,
          agent.desiredLookPos.x,
          agent.desiredLookPos.z
        ));
        const rawPitch = Math.atan2(targetY - eyeY, horizDist);
        agent.aimPitch = Part3Math.damp(
          agent.aimPitch || 0,
          Part3Math.clamp(rawPitch, -0.75, 0.75),
          12.0,
          dt
        );
      } else {
        agent.aimPitch = Part3Math.damp(agent.aimPitch || 0, 0, 8.0, dt);
      }
    }

    _syncSoldierTransform(agent, dt) {
      const soldier = agent.soldier;
      if (!soldier) return;

      // 1. 寫入標準 position / rotation / yaw / velocity 屬性
      if (soldier.position) {
        if (typeof soldier.position.set === 'function') {
          soldier.position.set(agent.position.x, agent.position.y, agent.position.z);
        } else {
          soldier.position.x = agent.position.x;
          soldier.position.y = agent.position.y;
          soldier.position.z = agent.position.z;
        }
      }

      soldier.yaw = agent.yaw;
      soldier.facingYaw = agent.yaw;

      if (soldier.rotation && typeof soldier.rotation.y === 'number') {
        soldier.rotation.y = agent.yaw;
      }

      const rootObj = soldier.root || soldier.mesh || soldier.group || null;
      if (rootObj) {
        if (rootObj.position && typeof rootObj.position.set === 'function') {
          rootObj.position.set(agent.position.x, agent.position.y, agent.position.z);
        }
        if (rootObj.rotation && typeof rootObj.rotation.y === 'number') {
          rootObj.rotation.y = agent.yaw;
        }
      }

      if (soldier.velocity) {
        soldier.velocity.x = agent.velocity.x;
        soldier.velocity.y = agent.velocity.y || 0;
        soldier.velocity.z = agent.velocity.z;
      } else {
        soldier.velocity = {
          x: agent.velocity.x,
          y: agent.velocity.y || 0,
          z: agent.velocity.z
        };
      }

      // 2. 若外部存在 28/29 號 Warzone Locomotion 模組，同步驅動其動畫狀態
      if (this._locomotionModule) {
        Part3Math.invokeFirst(
          this._locomotionModule,
          ['applyTacticalMotion', 'setSoldierMotion', 'setMotionState', 'updateSoldierLocomotion'],
          [
            soldier,
            {
              position: agent.position,
              velocity: agent.velocity,
              yaw: agent.yaw,
              speed: agent.horizontalSpeed,
              forwardSpeed: agent.forwardSpeed,
              lateralSpeed: agent.lateralSpeed,
              isCrouching: agent.isCrouching,
              crouchWeight: agent.crouchWeight,
              isSprinting: agent.isSprinting,
              isCrabStrafing: agent.crabGaitActive,
              isRolling: agent.isRolling,
              rollProgress: agent.rollProgress || 0,
              dt
            }
          ]
        );
      }
    }
  }

  // ===========================================================================
  // 15. 27_enemy_upper_lower_ik 雙向執行期橋接器（確保零修改 27 號模組下完全對齊）
  // ===========================================================================
  class IK27RuntimeBridge {
    constructor(ikAdapter, upperLowerIK) {
      this._ikAdapter = ikAdapter || null;
      this._upperLowerIK = upperLowerIK || null;
    }

    setUpperLowerIK(upperLowerIK) {
      this._upperLowerIK = upperLowerIK || null;
      if (this._ikAdapter) {
        Part3Math.invokeFirst(
          this._ikAdapter,
          ['setUpperLowerIK', 'setIKModule', 'bindIK', 'attach'],
          [this._upperLowerIK]
        );
      }
    }

    /**
     * 每幀將戰術意圖、掩體探頭、盲射、換彈、翻滾、手勢與瞄準資訊完整同步給 27 號模組
     */
    syncAgent(agent, dt, now) {
      if (!agent || !agent.soldier) return;

      // 遞減受擊硬直與手勢計時
      if (agent.hitFlinch > 0) {
        agent.hitFlinch = Math.max(0, agent.hitFlinch - dt * 3.8);
      }
      if (agent.fireKickDecay > 0) {
        agent.fireKickDecay = Math.max(0, agent.fireKickDecay - dt * 6.5);
      }
      if (agent.gestureTimer > 0) {
        agent.gestureTimer = Math.max(0, agent.gestureTimer - dt);
        if (agent.gestureTimer <= 0) {
          agent.activeGesture = (GESTURE_TYPES && GESTURE_TYPES.NONE) || 'none';
        }
      }

      // 判定當前是否處於開火／瞄準舉槍姿態
      const isBlindFiring = agent.coverSubstate === COVER_SUBSTATES.BLIND_FIRE;
      const isPeeking =
        agent.coverSubstate === COVER_SUBSTATES.PEEK_LEFT ||
        agent.coverSubstate === COVER_SUBSTATES.PEEK_RIGHT ||
        agent.coverSubstate === COVER_SUBSTATES.PEEK_OVER;
      const isAiming =
        !agent.isRolling &&
        !agent.isReloading &&
        agent.blindTimer <= 0 &&
        !agent.isSprinting &&
        Boolean(
          agent.hasDirectSight ||
          agent.forceAimWhileMoving ||
          isPeeking ||
          isBlindFiring ||
          agent.state === AI_STATES.SUPPRESS_FIRE ||
          agent.state === AI_STATES.TACTICAL_STRAFE ||
          agent.state === AI_STATES.SEARCH_LKP
        );

      agent.aimWeight = Part3Math.damp(agent.aimWeight || 0, isAiming ? 1.0 : 0.0, 11.0, dt);

      // 決定側身探頭符號（-1 左探頭 / 0 中立 / +1 右探頭）
      let peekSide = 0;
      if (agent.coverSubstate === COVER_SUBSTATES.PEEK_LEFT) peekSide = -1;
      else if (agent.coverSubstate === COVER_SUBSTATES.PEEK_RIGHT) peekSide = 1;

      const posePayload = {
        soldierId: agent.id,
        state: agent.state,
        coverSubstate: agent.coverSubstate,
        squadRole: agent.squadRole,

        // 運動學與 27 號步態對齊核心欄位
        velocity: { x: agent.velocity.x, y: 0, z: agent.velocity.z },
        worldVelocity: { x: agent.velocity.x, y: 0, z: agent.velocity.z },
        speed: agent.horizontalSpeed || 0,
        horizontalSpeed: agent.horizontalSpeed || 0,
        forwardSpeed: agent.forwardSpeed || 0,
        lateralSpeed: agent.lateralSpeed || 0,
        yaw: agent.yaw || 0,
        facingYaw: agent.yaw || 0,

        // 姿態與上下半身分層控制
        isCrouching: Boolean(agent.isCrouching),
        crouch: Boolean(agent.isCrouching),
        crouchWeight: agent.crouchWeight || 0,
        isSprinting: Boolean(agent.isSprinting),
        isCrabStrafing: Boolean(agent.crabGaitActive || agent.isCrabStrafing),
        isAiming,
        aimWeight: agent.aimWeight || 0,
        aimPitch: agent.aimPitch || 0,
        aimTarget: agent.desiredLookPos
          ? {
              x: agent.desiredLookPos.x,
              y: Number.isFinite(agent.desiredLookPos.y) ? agent.desiredLookPos.y : agent.position.y + 1.45,
              z: agent.desiredLookPos.z
            }
          : null,
        lookTarget: agent.desiredLookPos
          ? {
              x: agent.desiredLookPos.x,
              y: Number.isFinite(agent.desiredLookPos.y) ? agent.desiredLookPos.y : agent.position.y + 1.52,
              z: agent.desiredLookPos.z
            }
          : null,

        // 掩體探頭／盲射／換彈／翻滾／致盲／硬直
        peekSide,
        peekWeight: agent.peekWeight || 0,
        leanAmount: peekSide * (agent.peekWeight || 0),
        isBlindFiring,
        isReloading: Boolean(agent.isReloading),
        reloadProgress: agent.reloadDuration > 0
          ? Part3Math.clamp(1.0 - (agent.reloadTimer || 0) / agent.reloadDuration, 0, 1)
          : 0,
        isRolling: Boolean(agent.isRolling),
        rollProgress: agent.rollProgress || 0,
        rollDir: agent.rollDir || null,
        isBlinded: agent.blindTimer > 0,
        blindWeight: Part3Math.clamp((agent.blindTimer || 0) / 2.5, 0, 1),
        suppressionLevel: agent.suppressionLevel || 0,
        hitFlinch: agent.hitFlinch || 0,

        // 肢體戰術手勢
        gesture: agent.activeGesture || ((GESTURE_TYPES && GESTURE_TYPES.NONE) || 'none'),
        gestureTimer: agent.gestureTimer || 0,
        timestamp: now
      };

      // 1. 寫入 soldier 實體公開狀態屬性，讓 27_enemy_upper_lower_ik 在自身 update 階段可直接讀取
      const soldier = agent.soldier;
      soldier.tacticalPose = posePayload;
      soldier.aiState = agent.state;
      soldier.isCrouching = posePayload.isCrouching;
      soldier.crouchWeight = posePayload.crouchWeight;
      soldier.isAiming = posePayload.isAiming;
      soldier.aimWeight = posePayload.aimWeight;
      soldier.aimTarget = posePayload.aimTarget;
      soldier.lookTarget = posePayload.lookTarget;
      soldier.isReloading = posePayload.isReloading;
      soldier.isRolling = posePayload.isRolling;
      soldier.isBlindFiring = posePayload.isBlindFiring;
      soldier.peekSide = posePayload.peekSide;
      soldier.peekWeight = posePayload.peekWeight;
      soldier.activeGesture = posePayload.gesture;
      soldier.suppressionLevel = posePayload.suppressionLevel;

      if (soldier.userData && typeof soldier.userData === 'object') {
        soldier.userData.tacticalPose = posePayload;
        soldier.userData.aiState = agent.state;
      }

      // 2. 優先呼叫 PART 1 的 IK27Adapter 執行高階手勢與細粒度骨骼權重映射
      if (this._ikAdapter) {
        Part3Math.invokeFirst(
          this._ikAdapter,
          ['syncAgentToIK', 'syncToIK', 'applyAgentPose', 'updateAgent', 'sync', 'update'],
          [agent, this._upperLowerIK, dt, now, posePayload]
        );
      }

      // 3. 若 27_enemy_upper_lower_ik 暴露直接狀態同步介面則同步注入
      if (this._upperLowerIK) {
        Part3Math.invokeFirst(
          this._upperLowerIK,
          ['setEnemyTacticalState', 'setTacticalPose', 'syncEnemyIntent', 'setEnemyIntent'],
          [agent.id, posePayload, soldier]
        );
      }
    }

    /**
     * 觸發 27 號模組的開火後座力反饋
     */
    triggerFireKick(agent, intensity) {
      if (!agent) return;
      agent.fireKickDecay = 1.0;
      const strength = Number.isFinite(intensity) ? intensity : 1.0;

      if (this._ikAdapter) {
        const res = Part3Math.invokeFirst(
          this._ikAdapter,
          ['triggerFireKick', 'onWeaponFire', 'triggerRecoil'],
          [agent, this._upperLowerIK, strength]
        );
        if (res.called) return;
      }

      if (this._upperLowerIK && typeof this._upperLowerIK.triggerEnemyFireKick === 'function') {
        this._upperLowerIK.triggerEnemyFireKick(agent.id, strength);
      }
    }

    /**
     * 觸發戰術手勢（讓玩家透過視覺肢體信號預判敵方小隊意圖）
     */
    triggerGesture(agent, gestureType, duration, now) {
      if (!agent || !gestureType) return;
      agent.activeGesture = gestureType;
      agent.gestureTimer = Number.isFinite(duration) ? duration : 1.15;
      agent.lastGestureTime = now || 0;

      if (this._ikAdapter) {
        Part3Math.invokeFirst(
          this._ikAdapter,
          ['triggerGesture', 'playGesture', 'setGesture'],
          [agent, gestureType, agent.gestureTimer, now]
        );
      }
    }

    /**
     * 觸發受擊上半身硬直
     */
    triggerHitFlinch(agent, hitPoint, isHeadshot) {
      if (!agent) return;
      agent.hitFlinch = isHeadshot ? 1.0 : 0.65;

      if (this._ikAdapter) {
        Part3Math.invokeFirst(
          this._ikAdapter,
          ['triggerHitFlinch', 'onHitFlinch', 'applyFlinch'],
          [agent, this._upperLowerIK, hitPoint, isHeadshot]
        );
      }

      if (this._upperLowerIK) {
        Part3Math.invokeFirst(
          this._upperLowerIK,
          ['triggerEnemyHitFlinch', 'triggerHitReaction'],
          [agent.id, hitPoint, Boolean(isHeadshot)]
        );
      }
    }
  }

  // ===========================================================================
  // 16. 戰術代理人建構工廠（完整涵蓋 PART 1 / 2 / 3 與舊版 30 號介面欄位）
  // ===========================================================================
  function createTacticalAgent(soldier, index, customHp, options) {
    const opts = options || {};
    const id =
      (soldier && (soldier.id !== undefined ? soldier.id : soldier.soldierId)) ||
      `enemy_${index}_${Math.floor(Math.random() * 10000)}`;

    const personalityKey =
      opts.personality ||
      (soldier && soldier.personality) ||
      PERSONALITY_CYCLE[index % PERSONALITY_CYCLE.length];
    const preset = PERSONALITY_PRESETS[personalityKey] || PERSONALITY_PRESETS.tactician;

    const weaponKey =
      opts.weaponId ||
      (soldier && (soldier.weaponId || soldier.weaponType)) ||
      preset.defaultWeapon ||
      'assault_rifle';
    const weaponProfile =
      (WEAPON_PROFILES && (WEAPON_PROFILES[weaponKey] || WEAPON_PROFILES.assault_rifle)) || {
        id: weaponKey,
        magSize: 30,
        reloadTime: 2.35,
        optimalRangeMin: 8,
        optimalRangeMax: 32,
        maxRange: 55
      };

    const spawnX = soldier && soldier.position ? (soldier.position.x || 0) : 0;
    const spawnY = soldier && soldier.position ? (soldier.position.y || 0) : 0;
    const spawnZ = soldier && soldier.position ? (soldier.position.z || 0) : 0;
    const spawnYaw =
      soldier && typeof soldier.yaw === 'number'
        ? soldier.yaw
        : (soldier && soldier.rotation && typeof soldier.rotation.y === 'number' ? soldier.rotation.y : 0);

    const maxHp = Number.isFinite(customHp)
      ? customHp
      : (soldier && Number.isFinite(soldier.maxHp) ? soldier.maxHp : 100);
    const magSize = weaponProfile.magSize || 30;

    // 建置初始巡邏航點（圍繞出生點的戰術警戒四角路線）
    const patrolRadius = 5.5 + (index % 3) * 1.8;
    const baseAngle = index * 1.35;
    const patrolWaypoints = [];
    for (let w = 0; w < 4; w += 1) {
      const a = baseAngle + w * (Math.PI * 0.5);
      patrolWaypoints.push({
        x: spawnX + Math.cos(a) * patrolRadius,
        y: spawnY,
        z: spawnZ + Math.sin(a) * patrolRadius
      });
    }

    return {
      // 核心識別與實體引用
      id,
      index,
      soldier,
      seed: (index + 1) * 0.3719 + Math.random() * 0.1,
      squadId: opts.squadId || (soldier && soldier.squadId) || 'alpha',
      callsign: opts.callsign || `ALPHA-${index + 1}`,

      // 兵種與角色設定
      personality: preset.id,
      profile: preset,
      squadRole: preset.preferredRole,
      weaponId: weaponProfile.id || weaponKey,
      weaponProfile,

      // 生命狀態
      hp: maxHp,
      maxHp,
      alive: true,
      deathTime: 0,

      // 空間變換與運動狀態
      spawnPosition: { x: spawnX, y: spawnY, z: spawnZ },
      position: { x: spawnX, y: spawnY, z: spawnZ },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: spawnYaw,
      desiredYaw: spawnYaw,
      aimPitch: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      horizontalSpeed: 0,
      isMoving: false,
      isSprinting: false,
      crabGaitActive: false,

      // 決策輸出意圖（由 TacticalBrainFSM 寫入，LocomotionIntegrator 消費）
      desiredMoveDir: { x: 0, z: 0 },
      desiredMoveSpeed: 0,
      desiredLookPos: null,
      forceAimWhileMoving: false,
      isCrabStrafing: false,
      isCrouching: false,
      crouchWeight: 0,
      aimWeight: 0,
      peekWeight: 0,

      // 戰術狀態機欄位
      state: (AI_STATES && AI_STATES.PATROL) || 'patrol',
      prevState: null,
      stateEnterTime: 0,
      stateLockUntil: 0,
      stateTimer: 0,

      // 感官與記憶預判（SensorySystem）
      awareness: 0,                // 0 ~ 1 警戒值
      alertLevel: 'unaware',       // unaware / suspicious / alert / combat
      hasDirectSight: false,
      hasLineOfSight: false,       // 相容舊版 30 欄位
      inCoreVision: false,
      inPeripheralVision: false,
      lastSightTime: -999,
      lastKnownPlayerPos: null,    // 最後已知位置 (LKP)
      predictedTargetPos: null,    // 預判路線位置
      lastKnownTargetVel: { x: 0, y: 0, z: 0 },
      memoryTimer: 0,
      searchWaypoints: [],
      searchWaypointIndex: 0,
      investigatePos: null,
      investigateTimer: 0,
      lastHeardSoundPos: null,
      lastHeardSoundTime: -999,

      // 掩體與探頭子狀態（DynamicCoverEvaluator / TacticalBrainFSM）
      targetCover: null,
      activeCover: null,
      coverSubstate: (COVER_SUBSTATES && COVER_SUBSTATES.NONE) || 'none',
      coverSubstateTimer: 0,
      lastCoverSearchTime: -999,
      peekSide: 0,
      peekCyclesDone: 0,

      // 武器、彈藥、壓制與火力控制（WeaponFireController）
      ammo: magSize,
      maxAmmo: magSize,
      isReloading: false,
      reloadTimer: 0,
      reloadDuration: weaponProfile.reloadTime || 2.35,
      fireCooldown: 0,
      burstRemaining: 0,
      burstCooldown: 0,
      acquireTimer: 0,
      hasAcquiredTarget: false,
      lastFireTime: -999,

      // 火力壓制、翻滾躲避與閃光彈影響
      suppressionLevel: 0,         // 0 ~ 1
      underFireTimer: 0,
      recentDamageAccum: 0,
      recentDamageResetTimer: 0,
      hitFlinch: 0,
      fireKickDecay: 0,
      blindTimer: 0,
      isRolling: false,
      rollElapsed: 0,
      rollDuration: 0.58,
      rollProgress: 0,
      rollDir: { x: 0, z: 1 },
      rollCooldownUntil: -999,

      // 投擲物庫存（手榴彈／閃光彈）
      fragGrenades: preset.id === 'anchor' ? 1 : 2,
      flashbangs: preset.id === 'flanker' || preset.id === 'aggressor' ? 2 : 1,
      lastOrdnanceThrowTime: -999,

      // 包抄與橫移控制
      flankWaypoints: [],
      flankWaypointIndex: 0,
      flankSide: index % 2 === 0 ? 1 : -1,
      strafeDir: index % 2 === 0 ? 1 : -1,
      strafeFlipTimer: Part3Math.randRange(1.2, 2.5),

      // 巡邏狀態
      patrolWaypoints,
      patrolIndex: 0,
      patrolPauseTimer: 0,

      // 通訊與肢體手勢
      activeGesture: (GESTURE_TYPES && GESTURE_TYPES.NONE) || 'none',
      gestureTimer: 0,
      lastGestureTime: -999,
      lastCalloutTime: -999
    };
  }

  // ===========================================================================
  // 17. 主戰術小隊 AI 協調控制器（完全相容舊版 30_enemy_tactical_ai 公開介面）
  // ===========================================================================
  class EnemyTacticalAI {
    constructor() {
      this.initialized = false;
      this.soldierManager = null;
      this.locomotion = null;
      this.upperLowerIK = null;
      this.physics = null;

      // 代理人註冊表
      this._agents = new Map();
      this._agentCounter = 0;

      // 核心戰術子系統實例（於 init 時組裝）
      this._envAdapter = null;
      this._ikAdapter = null;
      this._ikBridge = null;
      this._sensory = null;
      this._coverEval = null;
      this._comms = null;
      this._squadDirector = null;
      this._ordnance = null;
      this._weaponCtrl = null;
      this._brainFSM = null;
      this._locomotionIntegrator = null;

      // 全域戰場時鐘與玩家運動估測
      this._simTime = 0;
      this._coverRefreshTimer = 0;
      this._lastPlayerPos = null;
      this._playerVelocity = { x: 0, y: 0, z: 0 };
      this._lastPlayerContext = null;

      // 備援投擲物清單（若外部無實體拋物線管理，則由 AI 內部模擬）
      this._fallbackOrdnance = [];

      // EventBus 退訂控制柄
      this._unsubscribers = [];
    }

    // -------------------------------------------------------------------------
    // 生命週期：初始化與子系統裝配
    // -------------------------------------------------------------------------
    init(options) {
      const opts = options || {};
      this.soldierManager = opts.soldierManager || TacticalWarfare.EnemySoldierMesh || this.soldierManager || null;
      this.locomotion = opts.locomotion || TacticalWarfare.EnemyWarzoneLocomotion || this.locomotion || null;
      this.upperLowerIK = opts.upperLowerIK || TacticalWarfare.EnemyUpperLowerIK || this.upperLowerIK || null;
      this.physics = opts.physics || TacticalWarfare.PhysicsCollision || this.physics || null;

      // 1. 建立環境適配器（彙整 PhysicsCollision / MapPropsCovers / MapBuildings）
      if (!this._envAdapter) {
        this._envAdapter = new TacticalEnvironmentAdapter({
          physics: this.physics,
          mapPropsCovers: TacticalWarfare.MapPropsCovers || null,
          mapBuildings: TacticalWarfare.MapBuildings || null
        });
      } else {
        Part3Math.invokeFirst(
          this._envAdapter,
          ['setSources', 'setPhysics', 'init'],
          [this.physics, TacticalWarfare.MapPropsCovers || null, TacticalWarfare.MapBuildings || null]
        );
      }

      // 2. 建立 27-IK 適配器與雙向橋接層
      if (!this._ikAdapter) {
        this._ikAdapter = new IK27Adapter(this.upperLowerIK);
      }
      if (!this._ikBridge) {
        this._ikBridge = new IK27RuntimeBridge(this._ikAdapter, this.upperLowerIK);
      } else {
        this._ikBridge.setUpperLowerIK(this.upperLowerIK);
      }

      // 3. 建立感官、掩體、通訊、小隊總監、投擲物、武器與大腦 FSM
      if (!this._sensory) {
        this._sensory = new SensorySystem();
      }
      if (!this._coverEval) {
        this._coverEval = new DynamicCoverEvaluator();
      }
      if (!this._comms) {
        this._comms = new TacticalCommsSystem(this._ikAdapter);
      }
      if (!this._ordnance) {
        this._ordnance = new OrdnanceAndThreatManager(this._comms);
      }
      if (!this._squadDirector) {
        this._squadDirector = new SquadTacticalDirector(this._comms, this._ordnance);
      }
      if (!this._weaponCtrl) {
        this._weaponCtrl = new WeaponFireController(this._ikAdapter, this._comms);
      }
      if (!this._brainFSM) {
        this._brainFSM = this._createBrainFSM();
      }

      // 4. 建立運動學與 27-IK 步態對齊整合器
      if (!this._locomotionIntegrator) {
        this._locomotionIntegrator = new TacticalLocomotionIntegrator({
          locomotion: this.locomotion,
          envAdapter: this._envAdapter
        });
      } else {
        this._locomotionIntegrator.setModules(this.locomotion, this._envAdapter);
      }

      // 5. 立即建立初始掩體快取
      this._refreshEnvironmentCache();

      // 6. 綁定 EventBus 事件（僅綁定一次）
      if (!this.initialized) {
        this._bindEvents();
        this.initialized = true;
      }

      return this;
    }

    /**
     * 安全裝配 TacticalBrainFSM，無論其建構子採物件參數或位置參數，均保證內部依賴引用完整注入
     */
    _createBrainFSM() {
      const deps = {
        sensory: this._sensory,
        coverEval: this._coverEval,
        coverEvaluator: this._coverEval,
        squadDirector: this._squadDirector,
        comms: this._comms,
        ordnance: this._ordnance,
        weaponCtrl: this._weaponCtrl,
        weaponController: this._weaponCtrl,
        ikAdapter: this._ikAdapter,
        envAdapter: this._envAdapter
      };

      let brain = null;
      if (TacticalBrainFSM.length <= 1) {
        brain = new TacticalBrainFSM(deps);
      } else {
        brain = new TacticalBrainFSM(
          this._coverEval,
          this._squadDirector,
          this._comms,
          this._ordnance,
          this._weaponCtrl,
          this._ikAdapter,
          this._sensory
        );
      }

      // 防禦性補齊內部依賴欄位，確保任何子方法呼叫均不為 undefined
      if (!brain._coverEval) brain._coverEval = this._coverEval;
      if (!brain._squadDirector) brain._squadDirector = this._squadDirector;
      if (!brain._comms) brain._comms = this._comms;
      if (!brain._ordnance) brain._ordnance = this._ordnance;
      if (!brain._weaponCtrl) brain._weaponCtrl = this._weaponCtrl;
      if (!brain._ikAdapter) brain._ikAdapter = this._ikAdapter;
      if (!brain._sensory) brain._sensory = this._sensory;
      if (!brain._envAdapter) brain._envAdapter = this._envAdapter;

      return brain;
    }

    _refreshEnvironmentCache() {
      if (!this._envAdapter) return;
      Part3Math.invokeFirst(
        this._envAdapter,
        ['refreshCovers', 'refreshCoverCache', 'refreshCache', 'rebuildCache', 'refresh'],
        [this.physics, TacticalWarfare.MapPropsCovers || null, TacticalWarfare.MapBuildings || null]
      );
      this._coverRefreshTimer = 4.0;
    }

    // -------------------------------------------------------------------------
    // EventBus 事件綁定（完全涵蓋原 30 號模組事件並擴充聽覺／壓制／手榴彈事件）
    // -------------------------------------------------------------------------
    _bindEvents() {
      if (!EventBus || !Events) return;

      const subscribe = (evtName, handler) => {
        if (!evtName || typeof EventBus.on !== 'function') return;
        const unsub = EventBus.on(evtName, handler);
        if (typeof unsub === 'function') {
          this._unsubscribers.push(unsub);
        } else if (typeof EventBus.off === 'function') {
          this._unsubscribers.push(() => EventBus.off(evtName, handler));
        }
      };

      // 1. 敵人中彈
      if (Events.ENEMY_HIT) {
        subscribe(Events.ENEMY_HIT, (payload) => {
          if (!payload) return;
          const sid =
            payload.soldierId !== undefined
              ? payload.soldierId
              : (payload.enemyId !== undefined ? payload.enemyId : (payload.id !== undefined ? payload.id : null));
          if (sid === null || sid === undefined) return;
          const dmg = Number.isFinite(payload.damage) ? payload.damage : (Number.isFinite(payload.amount) ? payload.amount : 25);
          const hitPt = payload.hitPoint || payload.point || payload.position || null;
          const isHead = Boolean(payload.isHeadshot || payload.headshot || payload.hitZone === 'head');
          this.applyDamageToEnemy(sid, dmg, hitPt, isHead, payload);
        });
      }

      // 2. 爆炸事件（破片手榴彈／爆裂物）
      const explosionEvt = Events.EXPLOSION_TRIGGERED || Events.EXPLOSION;
      if (explosionEvt) {
        subscribe(explosionEvt, (payload) => {
          if (!payload) return;
          const origin = payload.origin || payload.position || payload.point || null;
          if (!origin) return;
          const radius = Number.isFinite(payload.radius) ? payload.radius : 8.5;
          const maxDamage = Number.isFinite(payload.maxDamage) ? payload.maxDamage : (Number.isFinite(payload.damage) ? payload.damage : 110);
          this.applyExplosionDamage(origin, radius, maxDamage, payload);
          this.notifySound(origin, Math.max(radius * 5.5, 48.0), 'explosion', payload);
        });
      }

      // 3. 玩家開火事件（觸發聲學偵測＋彈道掠過壓制判定）
      const fireEvents = [
        Events.WEAPON_FIRE,
        Events.WEAPON_SHOOT,
        Events.FIRE_WEAPON,
        Events.BALLISTICS_FIRE,
        Events.SHOT_FIRED
      ];
      const seenFireEvt = new Set();
      for (let i = 0; i < fireEvents.length; i += 1) {
        const evt = fireEvents[i];
        if (!evt || seenFireEvt.has(evt)) continue;
        seenFireEvt.add(evt);
        subscribe(evt, (payload) => {
          if (!payload) return;
          // 忽略敵方自身射擊回聲，避免誤判玩家位置
          if (payload.isEnemy || payload.fromEnemy || payload.source === 'enemy' || payload.team === 'enemy') {
            return;
          }
          const origin = payload.origin || payload.muzzlePosition || payload.position || null;
          if (!origin) return;

          const isSilenced = Boolean(payload.suppressed || payload.isSilenced || payload.silenced);
          const hearRadius = isSilenced ? 11.5 : 46.0;
          this.notifySound(origin, hearRadius, isSilenced ? 'gunshot_suppressed' : 'gunshot', payload);

          // 若帶有射擊方向，對彈道掠過的敵人施加真實火力壓制值
          const dir = payload.direction || payload.dir || null;
          if (dir && Number.isFinite(dir.x) && Number.isFinite(dir.z)) {
            this._applyPlayerLineSuppression(origin, dir, payload.maxRange || 65.0);
          }
        });
      }

      // 4. 玩家腳步聲／衝刺聲／換彈聲（若系統有發送）
      const footstepEvt = Events.PLAYER_FOOTSTEP || Events.FOOTSTEP;
      if (footstepEvt) {
        subscribe(footstepEvt, (payload) => {
          if (!payload) return;
          const origin = payload.position || payload.origin || null;
          if (!origin) return;
          const radius = payload.isSprinting ? 15.0 : (payload.isCrouching ? 3.5 : 8.5);
          this.notifySound(origin, radius, 'footstep', payload);
        });
      }

      // 5. 玩家投擲手榴彈／閃光彈（觸發戰術預警與緊急翻滾轉移）
      const grenadeEvt = Events.GRENADE_THROWN || Events.PLAYER_GRENADE || Events.ORDNANCE_THROWN;
      if (grenadeEvt) {
        subscribe(grenadeEvt, (payload) => {
          if (!payload || payload.isEnemy || payload.team === 'enemy') return;
          const origin = payload.targetPos || payload.position || payload.origin || null;
          if (!origin) return;
          const radius = Number.isFinite(payload.radius) ? payload.radius : 7.0;
          const fuse = Number.isFinite(payload.fuse) ? payload.fuse : 2.8;
          const type = payload.type || 'frag';
          this.notifyGrenadeThreat(origin, radius, fuse, type, 'player');
        });
      }

      // 6. 遊戲重置
      if (Events.GAME_RESET) {
        subscribe(Events.GAME_RESET, () => {
          this.clearAgents();
        });
      }
    }

    // -------------------------------------------------------------------------
    // 代理人註冊、查詢與狀態快照（100% 相容原 30 號模組介面）
    // -------------------------------------------------------------------------
    registerAgent(soldier, customHp, options) {
      if (!soldier) return null;
      const existingId = soldier.id !== undefined ? soldier.id : soldier.soldierId;
      if (existingId !== undefined && this._agents.has(existingId)) {
        return this._agents.get(existingId);
      }

      const idx = this._agentCounter;
      this._agentCounter += 1;
      const agent = createTacticalAgent(soldier, idx, customHp, options);

      // 若環境適配器就緒，修整巡邏航點至可行走區域
      if (this._envAdapter && typeof this._envAdapter.isPointWalkable === 'function') {
        for (let i = 0; i < agent.patrolWaypoints.length; i += 1) {
          const wp = agent.patrolWaypoints[i];
          if (!this._envAdapter.isPointWalkable(wp.x, wp.z, 0.55)) {
            wp.x = Part3Math.lerp(agent.spawnPosition.x, wp.x, 0.45);
            wp.z = Part3Math.lerp(agent.spawnPosition.z, wp.z, 0.45);
          }
        }
      }

      this._agents.set(agent.id, agent);
      return agent;
    }

    unregisterAgent(soldierId) {
      const ag = this._agents.get(soldierId);
      if (!ag) return false;
      this._releaseAgentCover(ag);
      this._agents.delete(soldierId);
      return true;
    }

    getAgent(soldierId) {
      return this._agents.get(soldierId) || null;
    }

    getAllAgents() {
      return Array.from(this._agents.values());
    }

    getAliveCount() {
      let count = 0;
      this._agents.forEach((ag) => {
        if (ag && ag.alive && ag.hp > 0) count += 1;
      });
      return count;
    }

    getEnemyState(soldierId) {
      const ag = this._agents.get(soldierId);
      if (!ag) return null;
      return {
        id: ag.id,
        callsign: ag.callsign,
        squadId: ag.squadId,
        squadRole: ag.squadRole,
        personality: ag.personality,
        weaponId: ag.weaponId,
        hp: ag.hp,
        maxHp: ag.maxHp,
        alive: ag.alive,
        state: ag.state,
        coverSubstate: ag.coverSubstate,
        alertLevel: ag.alertLevel,
        awareness: ag.awareness,
        hasLineOfSight: ag.hasDirectSight,
        hasDirectSight: ag.hasDirectSight,
        inCoreVision: ag.inCoreVision,
        ammo: ag.ammo,
        maxAmmo: ag.maxAmmo,
        isReloading: ag.isReloading,
        isCrouching: ag.isCrouching,
        isRolling: ag.isRolling,
        isSprinting: ag.isSprinting,
        isCrabStrafing: ag.crabGaitActive,
        suppressionLevel: ag.suppressionLevel,
        blindTimer: ag.blindTimer,
        activeGesture: ag.activeGesture,
        position: { x: ag.position.x, y: ag.position.y, z: ag.position.z },
        velocity: { x: ag.velocity.x, y: ag.velocity.y, z: ag.velocity.z },
        yaw: ag.yaw,
        lastKnownPlayerPos: ag.lastKnownPlayerPos
          ? { x: ag.lastKnownPlayerPos.x, y: ag.lastKnownPlayerPos.y || 0, z: ag.lastKnownPlayerPos.z }
          : null,
        predictedTargetPos: ag.predictedTargetPos
          ? { x: ag.predictedTargetPos.x, y: ag.predictedTargetPos.y || 0, z: ag.predictedTargetPos.z }
          : null
      };
    }

    // -------------------------------------------------------------------------
    // 傷害、死亡、爆炸與戰場外部感官通報介面
    // -------------------------------------------------------------------------
    applyDamageToEnemy(soldierId, damage, hitPoint, isHeadshot, attackerInfo) {
      const ag = this._agents.get(soldierId);
      if (!ag || !ag.alive || ag.hp <= 0) return false;

      const dmg = Math.max(0, Number.isFinite(damage) ? damage : 0);
      ag.hp = Math.max(0, ag.hp - dmg);
      ag.underFireTimer = Math.max(ag.underFireTimer, 3.2);
      ag.suppressionLevel = Part3Math.clamp(ag.suppressionLevel + (isHeadshot ? 0.55 : 0.34), 0, 1);
      ag.recentDamageAccum += dmg;
      ag.recentDamageResetTimer = 1.6;

      // 同步士兵血量屬性
      if (ag.soldier) {
        ag.soldier.hp = ag.hp;
      }

      // 觸發 27-IK 受擊硬直
      if (this._ikBridge) {
        this._ikBridge.triggerHitFlinch(ag, hitPoint, isHeadshot);
      }

      // 陣亡處理
      if (ag.hp <= 0) {
        ag.alive = false;
        ag.deathTime = this._simTime;
        ag.state = (AI_STATES && AI_STATES.DEAD) || 'dead';
        ag.isRolling = false;
        ag.isReloading = false;
        ag.velocity.x = 0;
        ag.velocity.z = 0;
        this._releaseAgentCover(ag);

        if (ag.soldier && typeof ag.soldier.markDead === 'function') {
          ag.soldier.markDead(hitPoint, Boolean(isHeadshot));
        }

        // 通知存活隊友「隊友陣亡！」以強化警戒並推進包抄或壓制
        this._onSquadmateKilled(ag);

        if (EventBus && Events.ENEMY_KILL) {
          EventBus.emit(Events.ENEMY_KILL, {
            soldierId: ag.id,
            enemyId: ag.id,
            callsign: ag.callsign,
            squadRole: ag.squadRole,
            isHeadshot: Boolean(isHeadshot),
            position: { x: ag.position.x, y: ag.position.y, z: ag.position.z },
            hitPoint: hitPoint || null
          });
        }
        return true;
      }

      // 存活但遭射擊：立刻鎖定威脅來源方向並通報小隊
      const inferredThreat = this._inferThreatFromHit(ag, hitPoint, attackerInfo);
      if (inferredThreat) {
        ag.awareness = 1.0;
        ag.alertLevel = 'combat';
        ag.lastKnownPlayerPos = {
          x: inferredThreat.x,
          y: Number.isFinite(inferredThreat.y) ? inferredThreat.y : ag.position.y + 1.5,
          z: inferredThreat.z
        };
        ag.memoryTimer = Math.max(ag.memoryTimer, 14.0);
        ag.desiredLookPos = ag.lastKnownPlayerPos;

        this._alertNearbySquad(ag.position, inferredThreat, 24.0, ag.id);
      }

      // 短時間承受密集傷害且未處於翻滾冷卻：果斷戰術翻滾脫離火力線
      if (
        ag.recentDamageAccum >= 32 &&
        !ag.isRolling &&
        this._simTime >= ag.rollCooldownUntil
      ) {
        this._triggerEmergencyRoll(ag, inferredThreat || ag.lastKnownPlayerPos);
      } else if (this._comms) {
        Part3Math.invokeFirst(this._comms, ['callout', 'emitCallout'], [ag, 'UNDER_FIRE', this._simTime]);
      }

      return true;
    }

    applyExplosionDamage(origin, radius, maxDamage, sourceInfo) {
      if (!origin) return;
      const rad = Math.max(1.0, Number.isFinite(radius) ? radius : 8.5);
      const maxDmg = Math.max(1.0, Number.isFinite(maxDamage) ? maxDamage : 110);

      this._agents.forEach((ag) => {
        if (!ag || !ag.alive || ag.hp <= 0) return;
        const dist = Part3Math.distXZ(ag.position.x, ag.position.z, origin.x, origin.z);
        if (dist > rad) return;

        // 若掩體位於爆炸與敵人之間，提供寫實的 45% 破片衰減
        let coverMitigation = 1.0;
        if (this._envAdapter && typeof this._envAdapter.hasLineOfSight === 'function') {
          const blastFrom = { x: origin.x, y: (origin.y || 0) + 0.45, z: origin.z };
          const agentMid = { x: ag.position.x, y: ag.position.y + (ag.isCrouching ? 0.75 : 1.15), z: ag.position.z };
          if (!this._envAdapter.hasLineOfSight(blastFrom, agentMid)) {
            coverMitigation = 0.55;
          }
        }

        const falloff = 1.0 - dist / rad;
        const dmg = Math.round(maxDmg * falloff * falloff * coverMitigation);
        if (dmg > 0) {
          this.applyDamageToEnemy(ag.id, dmg, origin, false, sourceInfo);
        } else {
          ag.suppressionLevel = Part3Math.clamp(ag.suppressionLevel + 0.65, 0, 1);
          ag.underFireTimer = Math.max(ag.underFireTimer, 4.0);
        }
      });
    }

    /**
     * 聲學刺激入口：槍聲、腳步聲、爆炸聲皆透過此處傳遞至感官系統
     */
    notifySound(origin, radius, soundType, sourceInfo) {
      if (!origin) return;
      const rad = Number.isFinite(radius) ? radius : 25.0;
      const now = this._simTime;

      this._agents.forEach((ag) => {
        if (!ag || !ag.alive) return;
        const dist = Part3Math.distXZ(ag.position.x, ag.position.z, origin.x, origin.z);
        if (dist > rad) return;

        // 優先交由 PART 1 SensorySystem 進行衰減與聽覺誤差處理
        const res = Part3Math.invokeFirst(
          this._sensory,
          ['onSoundHeard', 'registerSound', 'processSound', 'hearSound'],
          [ag, origin, rad, soundType || 'gunshot', now, this._envAdapter]
        );

        if (!res.called) {
          // 備援聲學響應：依距離增加誤差與警戒值
          const distFactor = 1.0 - dist / rad;
          const jitter = (1.0 - distFactor) * 2.2;
          const heardPos = {
            x: origin.x + Part3Math.randRange(-jitter, jitter),
            y: Number.isFinite(origin.y) ? origin.y : ag.position.y + 1.4,
            z: origin.z + Part3Math.randRange(-jitter, jitter)
          };
          ag.lastHeardSoundPos = heardPos;
          ag.lastHeardSoundTime = now;

          const gain = soundType === 'explosion' ? 1.0 : (soundType === 'gunshot' ? 0.85 : 0.45);
          ag.awareness = Part3Math.clamp(ag.awareness + gain * (0.4 + 0.6 * distFactor), 0, 1);

          if (!ag.hasDirectSight) {
            ag.investigatePos = heardPos;
            ag.investigateTimer = Math.max(ag.investigateTimer, 6.5);
            if (ag.awareness >= 0.72) {
              ag.alertLevel = 'combat';
              ag.lastKnownPlayerPos = heardPos;
              ag.memoryTimer = Math.max(ag.memoryTimer, 11.0);
            } else if (ag.alertLevel === 'unaware') {
              ag.alertLevel = 'suspicious';
            }
          }
        }
      });
    }

    /**
     * 註冊即時投擲物威脅區（玩家或敵方投出的手榴彈／閃光彈）
     */
    notifyGrenadeThreat(origin, radius, fuseRemaining, ordnanceType, ownerId) {
      if (!origin) return;
      const now = this._simTime;
      const type = ordnanceType || 'frag';
      const rad = Number.isFinite(radius) ? radius : 7.0;
      const fuse = Number.isFinite(fuseRemaining) ? fuseRemaining : 2.6;

      // 通知 PART 2 OrdnanceAndThreatManager
      const res = Part3Math.invokeFirst(
        this._ordnance,
        ['registerThreat', 'registerExternalGrenade', 'addDangerZone', 'registerGrenade'],
        [
          {
            origin: { x: origin.x, y: origin.y || 0, z: origin.z },
            position: { x: origin.x, y: origin.y || 0, z: origin.z },
            radius: rad,
            fuseRemaining: fuse,
            detonateAt: now + fuse,
            type,
            ownerId: ownerId || 'player'
          },
          now
        ]
      );

      if (!res.called) {
        this._fallbackOrdnance.push({
          position: { x: origin.x, y: origin.y || 0.2, z: origin.z },
          radius: rad,
          fuseRemaining: fuse,
          type,
          ownerId: ownerId || 'player'
        });
      }

      // 威脅範圍內的敵人立刻高喊手榴彈警告並觸發緊急翻滾／衝刺脫離
      let warned = false;
      this._agents.forEach((ag) => {
        if (!ag || !ag.alive) return;
        const dist = Part3Math.distXZ(ag.position.x, ag.position.z, origin.x, origin.z);
        if (dist <= rad + 2.5) {
          if (!warned && this._comms) {
            Part3Math.invokeFirst(this._comms, ['callout', 'emitCallout'], [ag, 'GRENADE_INCOMING', now]);
            warned = true;
          }
          if (this._ikBridge && GESTURE_TYPES) {
            this._ikBridge.triggerGesture(ag, GESTURE_TYPES.TAKE_COVER || GESTURE_TYPES.FALL_BACK || 'take_cover', 0.9, now);
          }
          if (dist <= rad * 0.72 && !ag.isRolling && now >= ag.rollCooldownUntil) {
            this._triggerEmergencyRoll(ag, origin, true);
          }
        }
      });
    }

    // -------------------------------------------------------------------------
    // 每幀主更新管線（完整串聯感官 → 小隊戰術 → FSM 決策 → 物理運動 → 27-IK 同步）
    // -------------------------------------------------------------------------
    update(deltaTime, playerCtx) {
      if (!this.initialized) {
        this.init();
      }

      const dt = Part3Math.clamp(Number.isFinite(deltaTime) ? deltaTime : 0.016, 0.001, 0.08);
      this._simTime += dt;
      const now = this._simTime;

      // 1. 週期性同步場景靜態／動態掩體快取
      this._coverRefreshTimer -= dt;
      if (this._coverRefreshTimer <= 0) {
        this._refreshEnvironmentCache();
      }

      // 2. 從 SoldierManager 自動同步所有新生成的士兵實體
      if (this.soldierManager && typeof this.soldierManager.getAllSoldiers === 'function') {
        const soldiers = this.soldierManager.getAllSoldiers() || [];
        for (let i = 0; i < soldiers.length; i += 1) {
          const s = soldiers[i];
          if (!s) continue;
          const sid = s.id !== undefined ? s.id : s.soldierId;
          if (sid !== undefined && !this._agents.has(sid)) {
            this.registerAgent(s);
          }
        }
      }

      // 3. 彙整與估測玩家戰術狀態（位置、速度、蹲姿／趴姿、光影隱蔽度、是否存活）
      const normalizedPlayer = this._normalizePlayerContext(playerCtx, dt);
      this._lastPlayerContext = normalizedPlayer;

      // 4. 篩選所有存活代理人
      const aliveAgents = [];
      this._agents.forEach((ag) => {
        if (!ag) return;
        // 同步外部對 soldier 死亡狀態的變更
        if (ag.alive && ag.soldier && (ag.soldier.isDead || ag.soldier.dead || (Number.isFinite(ag.soldier.hp) && ag.soldier.hp <= 0))) {
          ag.alive = false;
          ag.hp = 0;
          this._releaseAgentCover(ag);
          return;
        }
        if (ag.alive && ag.hp > 0) {
          aliveAgents.push(ag);
        }
      });

      if (aliveAgents.length === 0) return;

      // 5. 更新所有進行中的手榴彈／閃光彈威脅與引爆效果
      this._updateOrdnance(aliveAgents, normalizedPlayer, dt, now);

      // 6. 逐員更新狀態衰減與多層級感官系統（核心視野／餘光／光影／姿態／LKP 記憶預判）
      for (let i = 0; i < aliveAgents.length; i += 1) {
        const ag = aliveAgents[i];
        this._tickAgentTimers(ag, dt);
        this._updateAgentSensory(ag, normalizedPlayer, dt, now);
      }

      // 7. 小隊協同戰術總監（自動分配壓制火力組、側翼包抄組、共享 LKP 與手榴彈逼位許可）
      this._updateSquadDirector(aliveAgents, normalizedPlayer, dt, now);

      // 8. 單兵戰術大腦 FSM 決策（掩體探頭／盲射／換彈／壓制／包抄／翻滾轉移／搜索 LKP）
      for (let i = 0; i < aliveAgents.length; i += 1) {
        const ag = aliveAgents[i];
        this._updateAgentBrain(ag, normalizedPlayer, aliveAgents, dt, now);
      }

      // 9. 物理運動積分與避障滑行（精準落入 27-IK 的走／併步／衝刺速度走廊）
      for (let i = 0; i < aliveAgents.length; i += 1) {
        const ag = aliveAgents[i];
        this._locomotionIntegrator.integrate(ag, aliveAgents, dt, now);
      }

      // 10. 27_enemy_upper_lower_ik 雙向同步（姿態、探頭、盲射、翻滾、手勢、瞄準）
      for (let i = 0; i < aliveAgents.length; i += 1) {
        const ag = aliveAgents[i];
        this._ikBridge.syncAgent(ag, dt, now);
      }

      // 11. 更新無線電語音冷卻與隊列（若 Comms 具備 update）
      if (this._comms) {
        Part3Math.invokeFirst(this._comms, ['update', 'tick'], [dt, now]);
      }
    }

    // -------------------------------------------------------------------------
    // 內部管線子步驟
    // -------------------------------------------------------------------------
    _normalizePlayerContext(playerCtx, dt) {
      const ctx = playerCtx || {};
      const gameState = TacticalWarfare.GameState || null;

      let pos = ctx.position || ctx.playerPos || ctx.pos || null;
      if (!pos && gameState && gameState.playerPosition) {
        pos = gameState.playerPosition;
      }

      const alive =
        ctx.alive !== undefined
          ? Boolean(ctx.alive)
          : (ctx.isAlive !== undefined ? Boolean(ctx.isAlive) : (ctx.hp === undefined || ctx.hp > 0));

      const isCrouching = Boolean(ctx.isCrouching || ctx.crouching || ctx.stance === 'crouch');
      const isProne = Boolean(ctx.isProne || ctx.prone || ctx.stance === 'prone');
      const isSprinting = Boolean(ctx.isSprinting || ctx.sprinting);

      // 玩家光影可見度（0.35 陰影暗處 ~ 1.25 強光空曠處，支援外部傳入 lightLevel / visibilityFactor）
      const lightLevel = Number.isFinite(ctx.lightLevel)
        ? Part3Math.clamp(ctx.lightLevel, 0.25, 1.35)
        : (Number.isFinite(ctx.visibilityFactor) ? Part3Math.clamp(ctx.visibilityFactor, 0.25, 1.35) : 1.0);

      let normalizedPos = null;
      if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
        const eyeHeight = isProne ? 0.45 : (isCrouching ? 1.05 : 1.62);
        const baseY = Number.isFinite(pos.y) ? pos.y : 0;
        normalizedPos = {
          x: pos.x,
          y: baseY,
          z: pos.z,
          eyeY: Number.isFinite(ctx.eyeY) ? ctx.eyeY : (baseY + eyeHeight)
        };

        if (this._lastPlayerPos && dt > 0.001) {
          const rawVx = (pos.x - this._lastPlayerPos.x) / dt;
          const rawVy = (baseY - this._lastPlayerPos.y) / dt;
          const rawVz = (pos.z - this._lastPlayerPos.z) / dt;
          this._playerVelocity.x = Part3Math.damp(this._playerVelocity.x, rawVx, 8.0, dt);
          this._playerVelocity.y = Part3Math.damp(this._playerVelocity.y, rawVy, 8.0, dt);
          this._playerVelocity.z = Part3Math.damp(this._playerVelocity.z, rawVz, 8.0, dt);
        }
        this._lastPlayerPos = { x: pos.x, y: baseY, z: pos.z };
      }

      const velocity = ctx.velocity
        ? { x: ctx.velocity.x || 0, y: ctx.velocity.y || 0, z: ctx.velocity.z || 0 }
        : { x: this._playerVelocity.x, y: this._playerVelocity.y, z: this._playerVelocity.z };

      return {
        alive: Boolean(alive && normalizedPos),
        position: normalizedPos,
        eyePosition: normalizedPos
          ? { x: normalizedPos.x, y: normalizedPos.eyeY, z: normalizedPos.z }
          : null,
        velocity,
        speed: Math.sqrt(velocity.x * velocity.x + velocity.z * velocity.z),
        isCrouching,
        isProne,
        isSprinting,
        stance: isProne ? 'prone' : (isCrouching ? 'crouch' : 'stand'),
        lightLevel,
        isFiring: Boolean(ctx.isFiring)
      };
    }

    _tickAgentTimers(agent, dt) {
      // 壓制值自然回落（處於掩體縮回狀態恢復更快）
      const inCoverHidden =
        agent.coverSubstate === COVER_SUBSTATES.HIDDEN ||
        agent.coverSubstate === COVER_SUBSTATES.RELOAD_IN_COVER;
      const suppressDecay = inCoverHidden ? 0.24 : 0.14;
      if (agent.suppressionLevel > 0) {
        agent.suppressionLevel = Math.max(0, agent.suppressionLevel - suppressDecay * dt);
      }

      if (agent.underFireTimer > 0) {
        agent.underFireTimer = Math.max(0, agent.underFireTimer - dt);
      }

      if (agent.recentDamageResetTimer > 0) {
        agent.recentDamageResetTimer -= dt;
        if (agent.recentDamageResetTimer <= 0) {
          agent.recentDamageAccum = 0;
        }
      }

      if (agent.blindTimer > 0) {
        agent.blindTimer = Math.max(0, agent.blindTimer - dt);
      }

      if (agent.fireCooldown > 0) {
        agent.fireCooldown = Math.max(0, agent.fireCooldown - dt);
      }

      if (agent.burstCooldown > 0) {
        agent.burstCooldown = Math.max(0, agent.burstCooldown - dt);
      }

      if (agent.isReloading) {
        agent.reloadTimer -= dt;
        if (agent.reloadTimer <= 0) {
          agent.isReloading = false;
          agent.reloadTimer = 0;
          agent.ammo = agent.maxAmmo;
        }
      }

      // 每幀重置移動與併步旗標，等待 FSM 重新寫入
      agent.desiredMoveDir.x = 0;
      agent.desiredMoveDir.z = 0;
      agent.desiredMoveSpeed = 0;
      agent.isCrabStrafing = false;
      agent.forceAimWhileMoving = false;
    }

    _updateAgentSensory(agent, playerCtx, dt, now) {
      // 優先調用 PART 1 的 SensorySystem（多層級視野＋光影姿態加權＋LKP 路線預判）
      const res = Part3Math.invokeFirst(
        this._sensory,
        ['updateAgent', 'updatePerception', 'evaluateAgent', 'update'],
        [agent, playerCtx, this._envAdapter, dt, now]
      );

      if (!res.called) {
        this._fallbackSensoryUpdate(agent, playerCtx, dt, now);
      }

      // 保持舊版欄位同步
      agent.hasLineOfSight = Boolean(agent.hasDirectSight);
    }

    _fallbackSensoryUpdate(agent, playerCtx, dt, now) {
      if (!playerCtx || !playerCtx.alive || !playerCtx.position || agent.blindTimer > 0) {
        agent.hasDirectSight = false;
        agent.inCoreVision = false;
        agent.inPeripheralVision = false;
        if (agent.memoryTimer > 0) {
          agent.memoryTimer = Math.max(0, agent.memoryTimer - dt);
          if (agent.memoryTimer <= 0) {
            agent.lastKnownPlayerPos = null;
            agent.predictedTargetPos = null;
          }
        }
        return;
      }

      const pPos = playerCtx.position;
      const dx = pPos.x - agent.position.x;
      const dz = pPos.z - agent.position.z;
      const dist = Math.sqrt(dx * dx + dz * dz);

      const angleToPlayer = Math.atan2(dx, dz);
      const relAngle = Math.abs(Part3Math.normalizeAngle(angleToPlayer - agent.yaw));

      // 核心視野（窄角遠距）與餘光視野（寬角中近距）
      const stanceFactor = playerCtx.isProne ? 0.55 : (playerCtx.isCrouching ? 0.78 : 1.0);
      const visScale = stanceFactor * (playerCtx.lightLevel || 1.0);
      const coreRange = 46.0 * visScale;
      const peripheralRange = 22.0 * visScale;

      const inCore = dist <= coreRange && relAngle <= 38 * DEG2RAD;
      const inPeripheral = dist <= peripheralRange && relAngle <= 78 * DEG2RAD;

      let hasLos = false;
      if (inCore || inPeripheral || dist <= 4.2) {
        const fromEye = {
          x: agent.position.x,
          y: agent.position.y + (agent.isCrouching ? 1.05 : 1.56),
          z: agent.position.z
        };
        const toEye = playerCtx.eyePosition || { x: pPos.x, y: pPos.y + 1.45, z: pPos.z };
        hasLos = this._envAdapter && typeof this._envAdapter.hasLineOfSight === 'function'
          ? this._envAdapter.hasLineOfSight(fromEye, toEye)
          : true;
      }

      agent.inCoreVision = Boolean(inCore && hasLos);
      agent.inPeripheralVision = Boolean(inPeripheral && hasLos);
      agent.hasDirectSight = Boolean(hasLos && (inCore || inPeripheral || dist <= 4.2));

      if (agent.hasDirectSight) {
        const gainRate = inCore ? 2.6 : 1.15;
        const speedBonus = 1.0 + Math.min(0.6, (playerCtx.speed || 0) * 0.12);
        agent.awareness = Part3Math.clamp(agent.awareness + gainRate * speedBonus * dt, 0, 1);

        if (agent.awareness >= 0.65 || dist < 11.0) {
          agent.alertLevel = 'combat';
          agent.lastSightTime = now;
          agent.lastKnownPlayerPos = { x: pPos.x, y: pPos.eyeY || pPos.y + 1.45, z: pPos.z };
          agent.lastKnownTargetVel.x = playerCtx.velocity.x;
          agent.lastKnownTargetVel.y = playerCtx.velocity.y;
          agent.lastKnownTargetVel.z = playerCtx.velocity.z;
          agent.memoryTimer = 16.0;

          // 預判 1.35 秒後的路線座標（脫離視線時供搜索與包抄使用）
          agent.predictedTargetPos = {
            x: pPos.x + playerCtx.velocity.x * 1.35,
            y: pPos.eyeY || pPos.y + 1.45,
            z: pPos.z + playerCtx.velocity.z * 1.35
          };
        } else {
          agent.alertLevel = 'suspicious';
        }
      } else {
        // 脫離視線後保留記憶並緩慢衰減，不會瞬間失憶
        if (agent.memoryTimer > 0) {
          agent.memoryTimer = Math.max(0, agent.memoryTimer - dt);
          if (agent.memoryTimer <= 0) {
            agent.lastKnownPlayerPos = null;
            agent.predictedTargetPos = null;
          }
        }
        if (agent.memoryTimer <= 0 && agent.investigateTimer <= 0) {
          agent.awareness = Math.max(0, agent.awareness - 0.12 * dt);
          if (agent.awareness <= 0.15) agent.alertLevel = 'unaware';
        }
      }
    }

    _updateSquadDirector(aliveAgents, playerCtx, dt, now) {
      if (!this._squadDirector) return;
      const res = Part3Math.invokeFirst(
        this._squadDirector,
        ['update', 'updateSquads', 'coordinateSquad', 'tick'],
        [aliveAgents, playerCtx, this._envAdapter, dt, now]
      );

      if (!res.called) {
        // 備援小隊協調：共享最新已知位置並確保同時存在壓制組與包抄組
        let latestLkp = null;
        let latestSightTime = -999;
        for (let i = 0; i < aliveAgents.length; i += 1) {
          const ag = aliveAgents[i];
          if (ag.lastKnownPlayerPos && ag.lastSightTime > latestSightTime) {
            latestSightTime = ag.lastSightTime;
            latestLkp = ag.lastKnownPlayerPos;
          }
        }

        if (latestLkp && now - latestSightTime < 12.0) {
          const ROLE_SUP = (SQUAD_ROLES && SQUAD_ROLES.SUPPRESSOR) || 'suppressor';
          const ROLE_FLK = (SQUAD_ROLES && SQUAD_ROLES.FLANKER) || 'flanker';
          let suppressors = 0;
          let flankers = 0;

          for (let i = 0; i < aliveAgents.length; i += 1) {
            const ag = aliveAgents[i];
            if (!ag.hasDirectSight && !ag.lastKnownPlayerPos) {
              ag.lastKnownPlayerPos = { x: latestLkp.x, y: latestLkp.y, z: latestLkp.z };
              ag.memoryTimer = Math.max(ag.memoryTimer, 10.0);
              ag.awareness = Math.max(ag.awareness, 0.85);
              ag.alertLevel = 'combat';
            }

            if (ag.personality === 'anchor' && suppressors < 2) {
              ag.squadRole = ROLE_SUP;
              suppressors += 1;
            } else if ((ag.personality === 'flanker' || ag.personality === 'aggressor') && flankers < 2) {
              ag.squadRole = ROLE_FLK;
              flankers += 1;
            } else if (suppressors === 0) {
              ag.squadRole = ROLE_SUP;
              suppressors += 1;
            } else {
              ag.squadRole = ROLE_FLK;
              flankers += 1;
            }
          }
        }
      }
    }

    _updateAgentBrain(agent, playerCtx, allAgents, dt, now) {
      // 翻滾中鎖定大腦切換，避免翻滾到一半硬切回直立
      if (agent.isRolling) return;

      // 閃光彈致盲期間：低姿掩蔽並原地退縮，不進行精準射擊
      if (agent.blindTimer > 0) {
        agent.isCrouching = true;
        agent.desiredMoveSpeed = 0.75;
        agent.desiredMoveDir.x = -Math.sin(agent.yaw);
        agent.desiredMoveDir.z = -Math.cos(agent.yaw);
        return;
      }

      const res = Part3Math.invokeFirst(
        this._brainFSM,
        ['updateAgent', 'update', 'tickAgent', 'step'],
        [agent, playerCtx, allAgents, this._envAdapter, dt, now]
      );

      if (!res.called) {
        // 極端防禦備援：即使 FSM 方法名變更仍維持基本警戒與作戰能力
        this._fallbackBasicDecision(agent, playerCtx, dt, now);
      }

      // 若掩體已抵達，確保 activeCover 與 targetCover 雙向同步
      if (agent.targetCover && !agent.activeCover) {
        const cPos = agent.targetCover.hidePos || agent.targetCover.position || agent.targetCover;
        if (cPos && Part3Math.distXZ(agent.position.x, agent.position.z, cPos.x, cPos.z) <= 0.85) {
          agent.activeCover = agent.targetCover;
        }
      }
    }

    _fallbackBasicDecision(agent, playerCtx, dt, now) {
      const threat = agent.lastKnownPlayerPos || (playerCtx && playerCtx.alive ? playerCtx.position : null);
      if (!threat || agent.alertLevel === 'unaware') {
        const wps = agent.patrolWaypoints;
        if (wps && wps.length > 0) {
          const wp = wps[agent.patrolIndex % wps.length];
          const d = Part3Math.distXZ(agent.position.x, agent.position.z, wp.x, wp.z);
          if (d < 0.85) {
            agent.patrolIndex = (agent.patrolIndex + 1) % wps.length;
          } else {
            const dir = Part3Math.normalizeXZ(wp.x - agent.position.x, wp.z - agent.position.z);
            agent.desiredMoveDir.x = dir.x;
            agent.desiredMoveDir.z = dir.z;
            agent.desiredMoveSpeed = (AI_CONFIG.locomotion && AI_CONFIG.locomotion.patrolWalkSpeed) || 1.55;
            agent.desiredLookPos = wp;
          }
        }
        return;
      }

      agent.desiredLookPos = threat;
      agent.forceAimWhileMoving = true;
      const dist = Part3Math.distXZ(agent.position.x, agent.position.z, threat.x, threat.z);
      if (dist > 18) {
        const dir = Part3Math.normalizeXZ(threat.x - agent.position.x, threat.z - agent.position.z);
        agent.desiredMoveDir.x = dir.x;
        agent.desiredMoveDir.z = dir.z;
        agent.desiredMoveSpeed = (AI_CONFIG.locomotion && AI_CONFIG.locomotion.tacticalAdvanceSpeed) || 1.98;
      } else {
        agent.strafeFlipTimer -= dt;
        if (agent.strafeFlipTimer <= 0) {
          agent.strafeDir *= -1;
          agent.strafeFlipTimer = Part3Math.randRange(1.4, 2.6);
        }
        const toT = Part3Math.normalizeXZ(threat.x - agent.position.x, threat.z - agent.position.z);
        agent.desiredMoveDir.x = -toT.z * agent.strafeDir;
        agent.desiredMoveDir.z = toT.x * agent.strafeDir;
        agent.desiredMoveSpeed = (AI_CONFIG.locomotion && AI_CONFIG.locomotion.crabStrafeSpeed) || 1.78;
        agent.isCrabStrafing = true;
      }

      if (agent.hasDirectSight && this._weaponCtrl && typeof this._weaponCtrl.tryFireAt === 'function') {
        this._weaponCtrl.tryFireAt(
          agent,
          threat,
          { isSuppressive: false, hasDirectSight: true },
          dt,
          now,
          this._envAdapter,
          this.getAllAgents()
        );
      }
    }

    _updateOrdnance(aliveAgents, playerCtx, dt, now) {
      if (this._ordnance) {
        Part3Math.invokeFirst(
          this._ordnance,
          ['update', 'tick', 'step'],
          [dt, now, aliveAgents, playerCtx, this._envAdapter]
        );
      }

      // 處理備援投擲物引信與爆炸／閃光彈效果
      for (let i = this._fallbackOrdnance.length - 1; i >= 0; i -= 1) {
        const item = this._fallbackOrdnance[i];
        item.fuseRemaining -= dt;
        if (item.fuseRemaining <= 0) {
          this._fallbackOrdnance.splice(i, 1);
          if (item.type === 'flashbang' || item.type === 'flash') {
            this._applyFlashbangEffect(item.position, item.radius, aliveAgents, playerCtx);
          } else {
            this.applyExplosionDamage(item.position, item.radius, 115, { ownerId: item.ownerId });
            if (EventBus && Events.PLAYER_DAMAGE && playerCtx && playerCtx.alive && playerCtx.position) {
              const pd = Part3Math.distXZ(playerCtx.position.x, playerCtx.position.z, item.position.x, item.position.z);
              if (pd <= item.radius) {
                const dmg = Math.round(85 * (1.0 - pd / item.radius));
                if (dmg > 0) {
                  EventBus.emit(Events.PLAYER_DAMAGE, {
                    damage: dmg,
                    source: 'enemy_grenade',
                    origin: item.position
                  });
                }
              }
            }
          }
        }
      }
    }

    _applyFlashbangEffect(origin, radius, aliveAgents, playerCtx) {
      const flashRad = Math.max(radius || 9.0, 9.0);
      for (let i = 0; i < aliveAgents.length; i += 1) {
        const ag = aliveAgents[i];
        const d = Part3Math.distXZ(ag.position.x, ag.position.z, origin.x, origin.z);
        if (d > flashRad) continue;
        const fromEye = { x: ag.position.x, y: ag.position.y + 1.5, z: ag.position.z };
        const hasLos = !this._envAdapter || typeof this._envAdapter.hasLineOfSight !== 'function'
          ? true
          : this._envAdapter.hasLineOfSight(fromEye, { x: origin.x, y: (origin.y || 0) + 0.5, z: origin.z });
        if (hasLos) {
          const factor = 1.0 - d / flashRad;
          ag.blindTimer = Math.max(ag.blindTimer, 1.4 + 2.4 * factor);
          ag.suppressionLevel = Part3Math.clamp(ag.suppressionLevel + 0.8, 0, 1);
        }
      }

      if (EventBus && (Events.PLAYER_FLASHED || Events.FLASHBANG_DETONATE) && playerCtx && playerCtx.alive && playerCtx.position) {
        const pd = Part3Math.distXZ(playerCtx.position.x, playerCtx.position.z, origin.x, origin.z);
        if (pd <= flashRad) {
          const evtName = Events.PLAYER_FLASHED || Events.FLASHBANG_DETONATE;
          EventBus.emit(evtName, {
            origin,
            intensity: Part3Math.clamp(1.0 - pd / flashRad, 0.15, 1.0),
            duration: 2.8 * (1.0 - (pd / flashRad) * 0.5)
          });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 戰場交互輔助方法（彈道壓制、緊急翻滾、小隊通報、掩體釋放）
    // -------------------------------------------------------------------------
    _applyPlayerLineSuppression(origin, dir, maxRange) {
      const now = this._simTime;
      this._agents.forEach((ag) => {
        if (!ag || !ag.alive) return;
        const distToRay = Part3Math.pointToRayDistXZ(
          ag.position.x,
          ag.position.z,
          origin.x,
          origin.z,
          dir.x,
          dir.z,
          maxRange
        );
        if (distToRay <= 2.65) {
          const closeness = 1.0 - distToRay / 2.65;
          ag.suppressionLevel = Part3Math.clamp(ag.suppressionLevel + 0.16 + 0.24 * closeness, 0, 1);
          ag.underFireTimer = Math.max(ag.underFireTimer, 2.6);

          // 遭到密集火力壓制且處於暴露區域時，果斷觸發翻滾轉移
          if (
            ag.suppressionLevel >= 0.82 &&
            !ag.activeCover &&
            !ag.isRolling &&
            now >= ag.rollCooldownUntil
          ) {
            this._triggerEmergencyRoll(ag, origin, false);
          }
        }
      });
    }

    _triggerEmergencyRoll(agent, threatPos, awayFromThreat) {
      const now = this._simTime;
      let dirX = 0;
      let dirZ = 0;

      if (threatPos) {
        const toThreat = Part3Math.normalizeXZ(threatPos.x - agent.position.x, threatPos.z - agent.position.z);
        if (awayFromThreat) {
          // 躲避手榴彈：直接背離爆心翻滾
          dirX = -toThreat.x;
          dirZ = -toThreat.z;
        } else {
          // 躲避槍線：垂直於射界進行側翻，並檢核哪一側有可行走空間
          const leftX = -toThreat.z;
          const leftZ = toThreat.x;
          const rightX = toThreat.z;
          const rightZ = -toThreat.x;
          const preferRight = agent.strafeDir >= 0;
          const firstX = preferRight ? rightX : leftX;
          const firstZ = preferRight ? rightZ : leftZ;
          const secondX = preferRight ? leftX : rightX;
          const secondZ = preferRight ? leftZ : rightZ;

          const canFirst = !this._envAdapter || typeof this._envAdapter.isPointWalkable !== 'function'
            ? true
            : this._envAdapter.isPointWalkable(agent.position.x + firstX * 2.1, agent.position.z + firstZ * 2.1, 0.45);
          if (canFirst) {
            dirX = firstX;
            dirZ = firstZ;
          } else {
            dirX = secondX;
            dirZ = secondZ;
          }
        }
      } else {
        dirX = Math.cos(agent.yaw);
        dirZ = -Math.sin(agent.yaw);
      }

      const norm = Part3Math.normalizeXZ(dirX, dirZ);
      agent.isRolling = true;
      agent.rollElapsed = 0;
      agent.rollDuration = 0.56;
      agent.rollProgress = 0;
      agent.rollDir = { x: norm.x || 1, z: norm.z || 0 };
      agent.rollCooldownUntil = now + 4.8;
      agent.isReloading = false;
      agent.state = (AI_STATES && AI_STATES.EVADE_ORDNANCE) || 'evade_ordnance';

      if (this._comms) {
        Part3Math.invokeFirst(this._comms, ['callout', 'emitCallout'], [agent, 'EVADING', now]);
      }
    }

    _inferThreatFromHit(agent, hitPoint, attackerInfo) {
      if (attackerInfo && attackerInfo.attackerPosition) {
        return attackerInfo.attackerPosition;
      }
      if (this._lastPlayerContext && this._lastPlayerContext.alive && this._lastPlayerContext.position) {
        return this._lastPlayerContext.position;
      }
      if (hitPoint && Number.isFinite(hitPoint.x) && Number.isFinite(hitPoint.z)) {
        const dx = hitPoint.x - agent.position.x;
        const dz = hitPoint.z - agent.position.z;
        const norm = Part3Math.normalizeXZ(dx, dz);
        if (norm.len > 0.05) {
          return {
            x: agent.position.x + norm.x * 16.0,
            y: agent.position.y + 1.5,
            z: agent.position.z + norm.z * 16.0
          };
        }
      }
      return null;
    }

    _alertNearbySquad(origin, threatPos, radius, excludeId) {
      const now = this._simTime;
      this._agents.forEach((other) => {
        if (!other || !other.alive || other.id === excludeId) return;
        const d = Part3Math.distXZ(other.position.x, other.position.z, origin.x, origin.z);
        if (d <= radius) {
          other.awareness = Math.max(other.awareness, 0.9);
          other.alertLevel = 'combat';
          if (!other.hasDirectSight && threatPos) {
            other.lastKnownPlayerPos = {
              x: threatPos.x,
              y: Number.isFinite(threatPos.y) ? threatPos.y : other.position.y + 1.5,
              z: threatPos.z
            };
            other.memoryTimer = Math.max(other.memoryTimer, 13.0);
            other.lastSightTime = Math.max(other.lastSightTime, now - 0.5);
          }
        }
      });
    }

    _onSquadmateKilled(deadAgent) {
      const now = this._simTime;
      let speaker = null;
      let nearestDist = Infinity;

      this._agents.forEach((other) => {
        if (!other || !other.alive || other.id === deadAgent.id) return;
        const d = Part3Math.distXZ(other.position.x, other.position.z, deadAgent.position.x, deadAgent.position.z);
        if (d <= 28.0) {
          other.awareness = 1.0;
          other.alertLevel = 'combat';
          other.suppressionLevel = Part3Math.clamp(other.suppressionLevel + 0.25, 0, 1);
          if (!other.lastKnownPlayerPos && deadAgent.lastKnownPlayerPos) {
            other.lastKnownPlayerPos = {
              x: deadAgent.lastKnownPlayerPos.x,
              y: deadAgent.lastKnownPlayerPos.y,
              z: deadAgent.lastKnownPlayerPos.z
            };
            other.memoryTimer = Math.max(other.memoryTimer, 14.0);
          }
          if (d < nearestDist) {
            nearestDist = d;
            speaker = other;
          }
        }
      });

      if (speaker && this._comms) {
        Part3Math.invokeFirst(this._comms, ['callout', 'emitCallout'], [speaker, 'MAN_DOWN', now]);
      }
    }

    _releaseAgentCover(agent) {
      if (!agent) return;
      if (this._coverEval) {
        Part3Math.invokeFirst(
          this._coverEval,
          ['releaseCover', 'releaseReservation', 'unreserveCover'],
          [agent.id, agent.activeCover || agent.targetCover]
        );
      }
      agent.activeCover = null;
      agent.targetCover = null;
      agent.coverSubstate = (COVER_SUBSTATES && COVER_SUBSTATES.NONE) || 'none';
    }

    // -------------------------------------------------------------------------
    // 戰術遙測、除錯快照與資源清理
    // -------------------------------------------------------------------------
    getSquadTelemetry() {
      const roles = { suppressor: 0, flanker: 0, assaulter: 0, pointman: 0, other: 0 };
      const states = {};
      let alive = 0;
      let inCombat = 0;

      this._agents.forEach((ag) => {
        if (!ag || !ag.alive) return;
        alive += 1;
        if (ag.alertLevel === 'combat') inCombat += 1;
        if (roles[ag.squadRole] !== undefined) roles[ag.squadRole] += 1;
        else roles.other += 1;
        states[ag.state] = (states[ag.state] || 0) + 1;
      });

      return {
        simTime: this._simTime,
        aliveCount: alive,
        inCombatCount: inCombat,
        roles,
        states
      };
    }

    getDebugSnapshot() {
      const agents = [];
      this._agents.forEach((ag) => {
        agents.push(this.getEnemyState(ag.id));
      });
      return {
        telemetry: this.getSquadTelemetry(),
        agents
      };
    }

    clearAgents() {
      this._agents.forEach((ag) => {
        this._releaseAgentCover(ag);
      });
      this._agents.clear();
      this._agentCounter = 0;
      this._fallbackOrdnance.length = 0;
      this._lastPlayerPos = null;
      this._playerVelocity.x = 0;
      this._playerVelocity.y = 0;
      this._playerVelocity.z = 0;

      if (this._coverEval) {
        Part3Math.invokeFirst(this._coverEval, ['clearReservations', 'reset', 'clear'], []);
      }
      if (this._ordnance) {
        Part3Math.invokeFirst(this._ordnance, ['clear', 'reset'], []);
      }
      if (this._squadDirector) {
        Part3Math.invokeFirst(this._squadDirector, ['reset', 'clear'], []);
      }
    }

    dispose() {
      for (let i = 0; i < this._unsubscribers.length; i += 1) {
        if (typeof this._unsubscribers[i] === 'function') {
          this._unsubscribers[i]();
        }
      }
      this._unsubscribers.length = 0;
      this.clearAgents();
      this.initialized = false;
    }
  }

  // ===========================================================================
  // 18. 單例實例化與 TacticalWarfare 模組註冊（與舊版 30 號模組匯出完全對齊）
  // ===========================================================================
  const enemyTacticalAIInstance = new EnemyTacticalAI();

  const moduleExport = {
    instance: enemyTacticalAIInstance,
    EnemyTacticalAI,
    TacticalLocomotionIntegrator,
    IK27RuntimeBridge,
    TacticalBrainFSM,
    SensorySystem,
    DynamicCoverEvaluator,
    SquadTacticalDirector,
    TacticalCommsSystem,
    TacticalEnvironmentAdapter,
    OrdnanceAndThreatManager,
    WeaponFireController,
    IK27Adapter,
    AI_CONFIG,
    AI_STATES,
    SQUAD_ROLES,
    COVER_SUBSTATES,
    GESTURE_TYPES,
    WEAPON_PROFILES,
    RADIO_CALLOUTS,
    PERSONALITY_PRESETS
  };

  TacticalWarfare.EnemyTacticalAI = enemyTacticalAIInstance;
  if (typeof TacticalWarfare.registerModule === 'function') {
    TacticalWarfare.registerModule('30_enemy_tactical_ai', moduleExport);
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
