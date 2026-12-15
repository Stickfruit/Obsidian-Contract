import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Car,
  Crosshair,
  Flag,
  Footprints,
  Hand,
  HeartPulse,
  MessageSquare,
  Shield,
  Smartphone,
  Sparkles,
  Swords,
  Trash2,
  Wine,
  Zap,
} from 'lucide-react';
import type { GameSnapshot } from '../types/game';
import { UI_STRINGS } from '../i18n/translations';

interface MobileControlsProps {
  snapshot: GameSnapshot;
  anyInjured: boolean;
  onMoveStick: (x: number, z: number) => void;
  onSprintToggle: (active: boolean) => void;
  onDrivingInput: (throttle: number, steer: number, handbrake: boolean) => void;
  onAttack: () => void;
  onThrowKunai: () => void;
  onInteract: () => void;
  onJump: () => void;
  onCrouch: () => void;
  onOpenWheel: () => void;
  onTalk: () => void;
  onRegen: () => void;
  onSurrender: () => void;
  onSecondaryVehicle: () => void;
  onTogglePhone: () => void;
}

export const MobileControls: React.FC<MobileControlsProps> = ({
  snapshot,
  anyInjured,
  onMoveStick,
  onSprintToggle,
  onDrivingInput,
  onAttack,
  onThrowKunai,
  onInteract,
  onJump,
  onCrouch,
  onOpenWheel,
  onTalk,
  onRegen,
  onSurrender,
  onSecondaryVehicle,
  onTogglePhone,
}) => {
  const t = UI_STRINGS[snapshot.language];

  // Virtual thumbstick state (on-foot)
  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const stickPointerIdRef = useRef<number | null>(null);
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [sprintLocked, setSprintLocked] = useState(false);

  // Driving multi-touch pedal/steer refs
  const steerLeftPointersRef = useRef(new Set<number>());
  const steerRightPointersRef = useRef(new Set<number>());
  const gasPointersRef = useRef(new Set<number>());
  const brakePointersRef = useRef(new Set<number>());
  const handbrakePointersRef = useRef(new Set<number>());

  const [drivingUi, setDrivingUi] = useState({
    left: false,
    right: false,
    gas: false,
    brake: false,
    handbrake: false,
  });

  const syncDriving = useCallback(() => {
    const left = steerLeftPointersRef.current.size > 0;
    const right = steerRightPointersRef.current.size > 0;
    const gas = gasPointersRef.current.size > 0;
    const brake = brakePointersRef.current.size > 0;
    const handbrake = handbrakePointersRef.current.size > 0;
    const throttle = (gas ? 1 : 0) - (brake ? 1 : 0);
    const steer = (left ? 1 : 0) - (right ? 1 : 0);
    onDrivingInput(throttle, steer, handbrake);
    setDrivingUi({ left, right, gas, brake, handbrake });
  }, [onDrivingInput]);

  // Reset virtual inputs if mode switches (e.g. entering/exiting car or unmounting)
  useEffect(() => {
    steerLeftPointersRef.current.clear();
    steerRightPointersRef.current.clear();
    gasPointersRef.current.clear();
    brakePointersRef.current.clear();
    handbrakePointersRef.current.clear();
    onDrivingInput(0, 0, false);
    setDrivingUi({
      left: false,
      right: false,
      gas: false,
      brake: false,
      handbrake: false,
    });
    stickPointerIdRef.current = null;
    setStickOffset({ x: 0, y: 0 });
    onMoveStick(0, 0);
  }, [snapshot.inVehicle, onDrivingInput, onMoveStick]);

  useEffect(() => {
    if (snapshot.isCrouching && sprintLocked) {
      setSprintLocked(false);
      onSprintToggle(false);
    }
  }, [snapshot.isCrouching, sprintLocked, onSprintToggle]);

  useEffect(() => {
    return () => {
      onMoveStick(0, 0);
      onSprintToggle(false);
      onDrivingInput(0, 0, false);
    };
  }, [onMoveStick, onSprintToggle, onDrivingInput]);

  const updateStickFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = stickBaseRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.38;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR && dist > 0) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      setStickOffset({ x: dx, y: dy });
      const nx = dx / maxR;
      const nz = -dy / maxR; // screen up -> forward (+Z)
      onMoveStick(nx, nz);
    },
    [onMoveStick],
  );

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (stickPointerIdRef.current !== null) return;
    stickPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateStickFromClient(e.clientX, e.clientY);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    e.preventDefault();
    updateStickFromClient(e.clientX, e.clientY);
  };

  const handleStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    stickPointerIdRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    setStickOffset({ x: 0, y: 0 });
    onMoveStick(0, 0);
  };

  const bindHoldHandlers = (setRef: React.MutableRefObject<Set<number>>) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.preventDefault();
      setRef.current.add(e.pointerId);
      e.currentTarget.setPointerCapture(e.pointerId);
      syncDriving();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      setRef.current.delete(e.pointerId);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      syncDriving();
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      setRef.current.delete(e.pointerId);
      syncDriving();
    },
  });

  const toggleSprint = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const next = !sprintLocked;
    setSprintLocked(next);
    onSprintToggle(next);
  };

  const stopOnly = (e: React.PointerEvent) => {
    e.stopPropagation();
  };

  const hasContext = Boolean(snapshot.contextPrompt);
  const usingConsumable = Boolean(snapshot.equippedConsumable);
  const usingGun =
    !usingConsumable &&
    (snapshot.equippedWeapon === 'pistol' ||
      snapshot.equippedWeapon === 'shotgun');
  const usingKunai =
    !usingConsumable && snapshot.equippedWeapon === 'kunai';

  const primaryLabel = usingConsumable
    ? t.mobileUseItem
    : usingGun
      ? t.mobileShoot
      : usingKunai
        ? t.mobileThrow
        : t.mobileAttack;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 select-none touch-none">
      {/* LEFT THUMB ZONE */}
      <div className="pointer-events-none fixed bottom-5 left-4 flex items-end gap-3 sm:bottom-6 sm:left-6">
        {snapshot.inVehicle ? (
          <div className="pointer-events-auto flex items-center gap-2.5 touch-none">
            <button
              type="button"
              aria-label={t.mobileSteerLeft}
              {...bindHoldHandlers(steerLeftPointersRef)}
              className={`flex h-14 w-16 flex-col items-center justify-center rounded-2xl border text-slate-100 shadow-lg transition-colors touch-none ${
                drivingUi.left
                  ? 'border-amber-400 bg-amber-500 text-slate-950'
                  : 'border-white/20 bg-[#090d16]/85 active:bg-amber-500/80'
              }`}
            >
              <ArrowLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              aria-label={t.mobileSteerRight}
              {...bindHoldHandlers(steerRightPointersRef)}
              className={`flex h-14 w-16 flex-col items-center justify-center rounded-2xl border text-slate-100 shadow-lg transition-colors touch-none ${
                drivingUi.right
                  ? 'border-amber-400 bg-amber-500 text-slate-950'
                  : 'border-white/20 bg-[#090d16]/85 active:bg-amber-500/80'
              }`}
            >
              <ArrowRight className="h-6 w-6" />
            </button>
          </div>
        ) : (
          <div className="pointer-events-auto flex items-end gap-2.5 touch-none">
            {/* Analog Virtual Thumbstick */}
            <div
              ref={stickBaseRef}
              onPointerDown={handleStickDown}
              onPointerMove={handleStickMove}
              onPointerUp={handleStickUp}
              onPointerCancel={handleStickUp}
              role="slider"
              aria-label={t.ctrlMove}
              aria-valuenow={Math.round(
                Math.hypot(stickOffset.x, stickOffset.y),
              )}
              className="relative flex h-28 w-28 items-center justify-center rounded-full border border-white/25 bg-[#090d16]/75 shadow-xl touch-none"
            >
              <div className="pointer-events-none absolute inset-3 rounded-full border border-white/10" />
              <div
                className="pointer-events-none flex h-12 w-12 items-center justify-center rounded-full border border-amber-300/75 bg-amber-500/85 shadow-md"
                style={{
                  transform: `translate(${stickOffset.x}px, ${stickOffset.y}px)`,
                }}
              >
                <div className="h-3 w-3 rounded-full bg-slate-950/75" />
              </div>
            </div>

            {/* Sprint Toggle */}
            <button
              type="button"
              onPointerDown={toggleSprint}
              aria-pressed={sprintLocked}
              className={`flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl border px-2.5 py-1.5 text-[10px] font-bold shadow-lg transition-colors touch-none ${
                sprintLocked || snapshot.isSprinting
                  ? 'border-amber-400 bg-amber-500 text-slate-950'
                  : 'border-white/20 bg-[#090d16]/85 text-slate-200'
              }`}
            >
              <Zap className="h-4 w-4" />
              <span className="leading-none whitespace-nowrap shrink-0">
                {t.mobileSprint}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* RIGHT THUMB ZONE */}
      <div className="pointer-events-none fixed bottom-5 right-4 flex flex-col items-end gap-2.5 sm:bottom-6 sm:right-6">
        {snapshot.inVehicle ? (
          <>
            {/* Top Driving Utility Row */}
            <div className="pointer-events-auto flex items-center gap-2 touch-none">
              {snapshot.canSurrender && (
                <button
                  type="button"
                  onPointerDown={stopOnly}
                  onClick={onSurrender}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-sky-400/60 bg-sky-600/90 px-3 py-2 text-xs font-bold text-white shadow-lg touch-none whitespace-nowrap shrink-0"
                >
                  <Flag className="h-4 w-4" />
                  {t.mobileSurrender}
                </button>
              )}

              {snapshot.contextPrompt === t.promptTruckCollectTrash && (
                <button
                  type="button"
                  onPointerDown={stopOnly}
                  onClick={onSecondaryVehicle}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-400/70 bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-lg touch-none whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-4 w-4" />
                  {t.mobileTrash}
                </button>
              )}

              <button
                type="button"
                onPointerDown={stopOnly}
                onClick={onInteract}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-400/60 bg-[#090d16]/90 px-3.5 py-2 text-xs font-bold text-amber-300 shadow-lg active:bg-amber-500 active:text-slate-950 touch-none whitespace-nowrap shrink-0"
              >
                <Car className="h-4 w-4" />
                {t.mobileExitCar}
              </button>
            </div>

            {/* Driving Pedals */}
            <div className="pointer-events-auto flex items-end gap-2.5 touch-none">
              <button
                type="button"
                {...bindHoldHandlers(handbrakePointersRef)}
                className={`flex h-12 min-w-[52px] flex-col items-center justify-center gap-0.5 rounded-xl border px-2 text-[10px] font-bold shadow-lg transition-colors touch-none ${
                  drivingUi.handbrake
                    ? 'border-rose-400 bg-rose-500 text-white'
                    : 'border-white/20 bg-[#090d16]/85 text-slate-200'
                }`}
              >
                <span className="leading-none whitespace-nowrap shrink-0">
                  {t.mobileHandbrake}
                </span>
              </button>

              <button
                type="button"
                {...bindHoldHandlers(brakePointersRef)}
                className={`flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-2xl border text-[10px] font-bold shadow-lg transition-colors touch-none ${
                  drivingUi.brake
                    ? 'border-red-400 bg-red-500 text-white'
                    : 'border-white/20 bg-[#090d16]/85 text-red-300'
                }`}
              >
                <ArrowDown className="h-5 w-5" />
                <span className="leading-none whitespace-nowrap shrink-0">
                  {t.mobileBrake}
                </span>
              </button>

              <button
                type="button"
                {...bindHoldHandlers(gasPointersRef)}
                className={`flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-2xl border text-[11px] font-bold shadow-lg transition-colors touch-none ${
                  drivingUi.gas
                    ? 'border-emerald-300 bg-emerald-400 text-slate-950'
                    : 'border-emerald-400/50 bg-[#090d16]/90 text-emerald-300'
                }`}
              >
                <ArrowUp className="h-6 w-6" />
                <span className="leading-none whitespace-nowrap shrink-0">
                  {t.mobileGas}
                </span>
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Top Contextual On-Foot Utility Row */}
            <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2 touch-none">
              {snapshot.canSurrender && (
                <button
                  type="button"
                  onPointerDown={stopOnly}
                  onClick={onSurrender}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-sky-400/60 bg-sky-600/95 px-3 py-2 text-xs font-bold text-white shadow-lg touch-none whitespace-nowrap shrink-0"
                >
                  <Flag className="h-4 w-4" />
                  {t.mobileSurrender}
                </button>
              )}

              {anyInjured && !snapshot.isRegenerating && (
                <button
                  type="button"
                  onPointerDown={stopOnly}
                  onClick={onRegen}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-400/70 bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 shadow-lg touch-none whitespace-nowrap shrink-0"
                >
                  <HeartPulse className="h-4 w-4" />
                  {t.mobileRegen}
                </button>
              )}

              {snapshot.talkTarget && (
                <button
                  type="button"
                  onPointerDown={stopOnly}
                  onClick={onTalk}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-400/70 bg-[#090d16]/92 px-3 py-2 text-xs font-bold text-amber-300 shadow-lg active:bg-amber-500 active:text-slate-950 touch-none whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="h-4 w-4" />
                  {t.mobileTalk}
                </button>
              )}

              <button
                type="button"
                onPointerDown={stopOnly}
                onClick={onTogglePhone}
                aria-label={t.mobilePhone}
                className="flex h-11 min-w-[44px] items-center justify-center gap-1 rounded-xl border border-sky-400/35 bg-[#090d16]/85 px-2.5 text-[10px] font-bold text-sky-300 shadow-lg active:bg-sky-500 active:text-slate-950 touch-none whitespace-nowrap shrink-0"
              >
                <Smartphone className="h-4 w-4" />
                <span className="hidden sm:inline">{t.mobilePhone}</span>
              </button>

              <button
                type="button"
                onPointerDown={stopOnly}
                onClick={onOpenWheel}
                className="flex h-11 min-w-[48px] items-center justify-center gap-1 rounded-xl border border-white/20 bg-[#090d16]/85 px-2.5 text-[11px] font-bold text-slate-100 shadow-lg active:border-amber-400 active:bg-amber-500 active:text-slate-950 touch-none whitespace-nowrap shrink-0"
              >
                <Shield className="h-4 w-4 text-amber-400" />
                <span>{t.mobileWheel}</span>
              </button>
            </div>

            {/* Middle Row: Crouch, Jump, Kunai */}
            <div className="pointer-events-auto flex items-center gap-2 touch-none">
              <button
                type="button"
                onPointerDown={stopOnly}
                onClick={onCrouch}
                aria-pressed={snapshot.isCrouching}
                className={`flex h-11 min-w-[52px] items-center justify-center gap-1 rounded-xl border px-2.5 text-[10px] font-bold shadow-lg transition-colors touch-none whitespace-nowrap shrink-0 ${
                  snapshot.isCrouching
                    ? 'border-sky-400 bg-sky-500 text-slate-950'
                    : 'border-white/20 bg-[#090d16]/85 text-slate-200'
                }`}
              >
                <Footprints className="h-3.5 w-3.5" />
                <span>{t.mobileCrouch}</span>
              </button>

              <button
                type="button"
                onPointerDown={stopOnly}
                onClick={onJump}
                className="flex h-11 min-w-[52px] items-center justify-center gap-1 rounded-xl border border-white/20 bg-[#090d16]/85 px-2.5 text-[10px] font-bold text-slate-200 shadow-lg active:border-amber-400 active:bg-amber-500 active:text-slate-950 touch-none whitespace-nowrap shrink-0"
              >
                <ArrowUp className="h-3.5 w-3.5" />
                <span>{t.mobileJump}</span>
              </button>

              <button
                type="button"
                onPointerDown={stopOnly}
                onClick={onThrowKunai}
                disabled={snapshot.kunaiCooldown > 0.05}
                className={`flex h-11 min-w-[52px] items-center justify-center gap-1 rounded-xl border px-2.5 text-[10px] font-bold shadow-lg transition-opacity touch-none whitespace-nowrap shrink-0 ${
                  snapshot.kunaiCooldown > 0.05
                    ? 'border-white/10 bg-[#090d16]/55 text-slate-500 opacity-60'
                    : 'border-white/20 bg-[#090d16]/85 text-amber-300 active:bg-amber-500 active:text-slate-950'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t.mobileThrow}</span>
              </button>
            </div>

            {/* Bottom Row: Interact + Primary Attack/Fire */}
            <div className="pointer-events-auto flex items-end gap-3 touch-none">
              <button
                type="button"
                onPointerDown={stopOnly}
                onClick={onInteract}
                className={`flex h-13 min-w-[58px] flex-col items-center justify-center gap-0.5 rounded-2xl border px-3 text-[10px] font-bold shadow-lg transition-colors touch-none whitespace-nowrap shrink-0 ${
                  hasContext
                    ? 'border-amber-300 bg-amber-500 text-slate-950 active:bg-amber-400'
                    : 'border-white/20 bg-[#090d16]/85 text-slate-200 active:bg-white/20'
                }`}
              >
                <Hand className="h-4 w-4" />
                <span className="leading-none">{t.mobileInteract}</span>
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  onAttack();
                }}
                className={`flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-full border-2 text-[10px] font-bold shadow-xl transition-transform active:scale-95 touch-none ${
                  snapshot.canSilenceWitness
                    ? 'border-rose-300 bg-rose-600 text-white'
                    : usingConsumable
                      ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                      : 'border-amber-300 bg-amber-500 text-slate-950'
                }`}
              >
                {usingConsumable ? (
                  <Wine className="h-6 w-6" />
                ) : usingGun ? (
                  <Crosshair className="h-6 w-6" />
                ) : usingKunai ? (
                  <Sparkles className="h-6 w-6" />
                ) : (
                  <Swords className="h-6 w-6" />
                )}
                <span className="leading-none whitespace-nowrap shrink-0">
                  {primaryLabel}
                </span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
