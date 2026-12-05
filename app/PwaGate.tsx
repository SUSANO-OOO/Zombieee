"use client";

// PWA shell.
//
// Wraps the game rather than editing it, so the 0.9.5.2 asset and audio
// recovery paths stay exactly as they shipped.
//
// The gate stands in front of the title twice, and only twice: once in a browser
// tab, to invite the player to install, and once on the first home-screen launch,
// to download the pack into the app they will keep. Neither is a wall - the
// invitation can be declined and the tab plays on - and an installed app that
// already holds its pack sees neither.
//
// Recovery here never navigates and never reloads: a failed or interrupted
// download is retried in place, which is the same rule Issue #113 established
// for in-battle asset retry.

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {emitV100PwaControlSound} from "./v100InterfaceAudio.js";
import "./pwaPhoneFinish.css";
import { createPortal } from "react-dom";
import { readPwaBootState } from "./pwaBoot.js";
import { createPaintedBrowserEntry } from "./pwaBrowserEntry.js";
import { readBrowserPlayChoice, rememberBrowserPlayChoice } from "./pwaBrowserChoice.js";
import { useGameModalScope } from "./useGameModalScope";

import {
  ASSET_CATEGORY_LABELS,
  distinctDownloadBytes,
  formatBytes,
  planInstall,
} from "./pwaAssetManifest.js";
import { createAssetStore, persistStorage } from "./pwaAssetStore.js";
import { createAssetDownloadSession } from "./pwaDownloadSession.js";
import { finalizePwaDownload, recoverVerifiedPwaManifest } from "./pwaInstallFinalize.js";
import { assessCommitRecovery, manifestsEqual } from "./pwaManifestCommit.js";
import {
  activateWaitingWorker,
  canPlayOffline,
  createAssetFetcher,
  derivePwaPhase,
  describeFailureDiagnostics,
  describeInstall,
  describeInstallGuidance,
  describeInstallOffer,
  describeProgress,
  formatFailureDiagnostics,
  fetchPublishedManifest,
  isPwaSupported,
  isStandaloneDisplay,
  registerServiceWorker,
  requestFromServiceWorker,
} from "./pwaRuntime.js";
import { describeUpdate, evaluateActivationSafety, evaluateUpdate } from "./pwaUpdatePlanner.js";
import { resolvePwaBaseUrl } from "./pwaBasePath.js";
import {canUseVerifiedPwaArtwork,verifiedPwaArtworkPaths} from "./pwaArtworkAvailability.js";
import {V100_UI_MATERIAL_ART} from "./v100PreparationArt.js";
import {V100_BOSS_DOSSIER_ART} from "./v100BossDossierArt.js";
import {V100_BOSS_DEFEAT_ART} from "./v100BossDefeatArt.js";
import {V100_BOSS_ATTACK_ART} from "./v100BossAttackArt.js";
import {V100_BOSS_FLOOR_ART} from "./v100BossFloorArt.js";
import {V100_MANUAL_IMPACT_ART} from "./v100ManualImpactArt.js";
import {V100_PARTICLE_MATERIAL_ART} from "./v100ParticleMaterialArt.js";
import {V100_KING_EXHAUST_ART} from "./v100KingExhaustArt.js";
import {V100_GUARD_IMPACT_ART} from "./v100GuardImpactArt.js";
import {V100_GUARD_ACTIVATION_ART} from "./v100GuardActivationArt.js";
import {V100_GROUND_FIRE_BED_ART} from "./v100GroundFireArt.js";
import {V100_BALLISTIC_MATERIAL_ART} from "./v100BallisticMaterialArt.js";
import {PwaBattleArtworkPathsContext} from "./pwaBattleArtworkContext.js";
import {PwaManualFoleyPathsContext,PwaBossCollapsePathsContext,PwaBossSkillPathsContext,PwaGunFinishPathsContext} from "./pwaAudioAvailabilityContext.js";
import {PWA_MANUAL_FOLEY_FILES} from "./pwaManualFoleyFiles.js";
import {PWA_PAN_GUARD_FILE} from "./pwaPanGuardFile.js";
import {PWA_GUN_FINISH_FILES} from "./pwaGunFinishFiles.js";
import {PWA_PISTOL_TAKE_FILES} from "./pwaPistolTakeFiles.js";
import {PWA_CHIHA_SALVO_FILES} from "./pwaChihaSalvoFiles.js";
import {PWA_MANUAL_STRIKE_FILES} from "./pwaManualStrikeFiles.js";
import {PWA_HACHI_CROWBAR_FILES} from "./pwaHachiCrowbarFiles.js";
import {PWA_BOSS_COLLAPSE_FILES} from "./pwaBossCollapseFiles.js";
import {PWA_BOSS_SKILL_FILES} from "./pwaBossSkillFiles.js";

type Manifest = { version: string; releaseSha: string; assets: Array<Record<string, unknown>> };

function setPublishedManifestState(state: "loading" | "ready" | "unreachable" | "deferred" | "unsupported") {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.pwaManifestState = state;
}

// Release metadata may be slow, but the request itself must not be aborted:
// WebKit can report that as a failed production asset request. A separate UI
// watchdog below releases a committed offline generation while the fetch keeps
// running. A response after that release waits for a safe game screen so it
// cannot replace a live battle with a commit-recovery screen.
const PUBLISHED_MANIFEST_GATE_MS = 10_000;

function readSafetyFromDocument() {
  if (typeof document === "undefined") return {};
  const data = document.documentElement.dataset;
  return {
    screen: data.pwaScreen ?? "title",
    battleActive: data.pwaBattleActive === "true",
    resultSaving: data.pwaResultSaving === "true",
    saveMutationPending: data.pwaSaveMutationPending === "true" || data.pwaMaintenancePending === "true",
  };
}

/**
 * The save environment the game has worked out for itself. It used to sit on the
 * title screen, where an origin and a storage scope meant nothing to a player;
 * it now lives in the data screen, and reaches this component through the same
 * dataset bridge the activation-safety facts already use.
 */
function readSaveEnvironmentFromDocument() {
  if (typeof document === "undefined") return null;
  const data = document.documentElement.dataset;
  if (!data.saveEnvironmentKind) return null;
  return {
    kind: data.saveEnvironmentKind,
    label: data.saveEnvironmentLabel ?? "",
    origin: data.saveEnvironmentOrigin ?? "",
    storageScope: data.saveEnvironmentScope ?? "",
    isolationNotice: data.saveEnvironmentIsolation ?? "",
  };
}

/** Screens where a data-management entry point belongs. */
const DATA_SCREENS = new Set(["title"]);

const STEP_ICONS: Record<string, React.ReactNode> = {
  // The iOS share glyph: a box with an arrow leaving the top of it.
  share: (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3.5v10" />
      <path d="M8.5 7 12 3.5 15.5 7" />
      <path d="M6 11v8.5h12V11" />
    </svg>
  ),
  add: (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="M12 8.5v7M8.5 12h7" />
    </svg>
  ),
  confirm: (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M5 12.5 10 17.5 19 7" />
    </svg>
  ),
  menu: (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  ),
};

const STEP_ARROWS: Record<string, string> = { down: "↓", up: "↑" };

function InstallSteps({ steps }: { steps: Array<Record<string, unknown>> }) {
  if (steps.length === 0) return null;
  return (
    <ol className="pwa-install-steps">
      {steps.map((step, index) => {
        const icon = typeof step.icon === "string" ? STEP_ICONS[step.icon] : null;
        const arrow = typeof step.arrow === "string" ? STEP_ARROWS[step.arrow] : null;
        return (
          <li key={String(step.text)}>
            <span className="pwa-step-number" aria-hidden="true">{index + 1}</span>
            <span className="pwa-step-body">
              {icon && <span className="pwa-step-icon">{icon}</span>}
              <span className="pwa-step-text">{String(step.text).split(/(「[^」]+」)/u).map((part, i) =>
                part.startsWith("「") ? <span key={i} className="pwa-step-control-name">{part}</span> : part
              )}</span>
              {arrow && <span className="pwa-step-arrow" aria-hidden="true">{arrow}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function CopyDiagnostics({ text }: { text: string }) {
  const [result, setResult] = useState<"idle" | "copied" | "manual">("idle");

  useEffect(() => {
    if (result !== "copied") return;
    const timer = window.setTimeout(() => setResult("idle"), 2400);
    return () => window.clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult("copied");
    } catch {
      setResult("manual");
    }
  }

  return <>
    <button type="button" onClick={copy}>{result === "copied" ? "コピーしました" : "診断情報をコピー"}</button>
    {result === "manual" && <label>診断情報を選択してコピーしてください
      <textarea readOnly value={text} onFocus={event => event.currentTarget.select()} />
    </label>}
  </>;
}

export function PwaGate({ children }: { children: React.ReactNode }) {
  useGameModalScope();
  const [supported, setSupported] = useState(false);
  const [registrationFailed, setRegistrationFailed] = useState(false);
  const [registrationError, setRegistrationError] = useState<string | null>(null);
  const [registrationFailureAcknowledged, setRegistrationFailureAcknowledged] = useState(false);
  const [offerDismissed, setOfferDismissed] = useState(() => readBrowserPlayChoice());
  const [browserPlayPending, setBrowserPlayPending] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [installedManifest, setInstalledManifest] = useState<Manifest | null>(null);
  const [publishedManifest, setPublishedManifest] = useState<Manifest | null>(null);
  // The rollback generation, kept so the data screen can account for every byte
  // on the device rather than only the ones the active version uses.
  const [previousManifest, setPreviousManifest] = useState<Manifest | null>(null);
  const [registrationScope, setRegistrationScope] = useState<string | null>(null);
  const [storedHashes, setStoredHashes] = useState<Set<string>>(() => new Set());
  const [progress, setProgress] = useState<ReturnType<typeof describeProgress> | null>(null);
  const [downloadState, setDownloadState] = useState<string | null>(null);
  const [commitRecoveryBusy, setCommitRecoveryBusy] = useState(false);
  const [storage, setStorage] = useState<{ available: number } | null>(null);
  const [showStorage, setShowStorage] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [repairDismissed, setRepairDismissed] = useState(false);
  const [safety, setSafety] = useState<Record<string, unknown>>({});
  const [saveEnvironment, setSaveEnvironment] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manifestUnreachable, setManifestUnreachable] = useState(false);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [deferredPublishedManifest, setDeferredPublishedManifest] = useState<Manifest | null>(null);
  // The last failure, kept until the next success or an explicit dismissal, so
  // a player can still read it after they have looked away from the screen.
  const [diagnostics, setDiagnostics] = useState<ReturnType<typeof describeFailureDiagnostics> | null>(null);
  const [stalledSince, setStalledSince] = useState<number | null>(null);
  const [stalledSeconds, setStalledSeconds] = useState(0);
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<unknown> } | null>(null);
  const [installStatus, setInstallStatus] = useState<"idle" | "requested" | "added">("idle");
  const addedToHomeScreen = installStatus === "added";
  const [booted, setBooted] = useState(false);
  const [bootFailure, setBootFailure] = useState(false);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [storageHost, setStorageHost] = useState<HTMLElement | null>(null);
  const [campaignStorageMenu, setCampaignStorageMenu] = useState(false);
  const [maintenance, setMaintenance] = useState<"clearing" | "failed" | null>(null);
  // A standalone launch cannot decide whether a fully cached candidate still
  // needs its generation pointer until the published manifest has either
  // arrived or failed its lookup. This closes the reload-time gap where
  // an old active generation could briefly mount before commit recovery ran.
  const [publishedChecked, setPublishedChecked] = useState(false);

  const baseUrl = useMemo(
    () => (typeof window === "undefined" ? "/" : resolvePwaBaseUrl(window)),
    [],
  );
  const storeRef = useRef<ReturnType<typeof createAssetStore> | null>(null);
  const sessionRef = useRef<ReturnType<typeof createAssetDownloadSession> | null>(null);
  const finalizeSessionRef = useRef<((final: { state?: string } | null | undefined) => Promise<unknown>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const commitRecoveryRef = useRef<Promise<unknown> | null>(null);
  const manifestLookupRef = useRef(0);
  const deferredManifestLookupRef = useRef(0);
  // Read inside the download callback, which must not be rebuilt every time one
  // of these changes or an in-flight session would be replaced mid-transfer.
  const installPlanRef = useRef<{ pendingCount: number; pendingBytes: number; satisfiedBytes?: number } | null>(null);
  const installedManifestRef = useRef<Manifest | null>(null);
  const storedHashesRef = useRef<Set<string>>(new Set());
  const browserPlayTransitionRef = useRef<ReturnType<typeof createPaintedBrowserEntry> | null>(null);
  useEffect(() => () => {
    browserPlayTransitionRef.current?.dispose();
    browserPlayTransitionRef.current = null;
  }, []);
  const onPwaControlClick = useCallback((event: MouseEvent<HTMLElement>) => {
    emitV100PwaControlSound(event, window);
  }, []);
  const beginBrowserPlay = useCallback(() => {
    browserPlayTransitionRef.current ??= createPaintedBrowserEntry({
      requestFrame: (callback: FrameRequestCallback) => window.requestAnimationFrame(callback),
      cancelFrame: (frame: number) => window.cancelAnimationFrame(frame),
      onPending: setBrowserPlayPending,
      onEnter: () => { rememberBrowserPlayChoice(); setOfferDismissed(true); setRegistrationFailureAcknowledged(true); },
    });
    browserPlayTransitionRef.current.request();
  }, []);
  const refreshStored = useCallback(async () => {
    const store = storeRef.current;
    if (!store) return new Set<string>();
    const hashes = await store.storedHashes();
    setStoredHashes(hashes);
    return hashes;
  }, []);

  /**
   * Loads the published release metadata. Separated so the first-run screen can
   * offer a retry: a home-screen launch with no connection and nothing installed
   * has no manifest to plan from, and must say so instead of showing an empty
   * panel with no way forward.
   */
  const loadPublishedManifest = useCallback(async () => {
    const lookup = ++manifestLookupRef.current;
    setError(null);
    setManifestUnreachable(false);
    setManifestError(null);
    setPublishedManifestState("loading");
    const watchdog = window.setTimeout(() => {
      if (manifestLookupRef.current !== lookup) return;
      // Only local committed content can be playable without published
      // metadata. The ordinary phase calculation still blocks a first install
      // or an incomplete pack. Do not apply a later response over an already
      // released active generation: a complete candidate could unmount battle.
      if (installedManifestRef.current) deferredManifestLookupRef.current = lookup;
      setManifestUnreachable(true);
      setManifestError("配信データの応答を10秒待ちましたが、確認できませんでした。");
      setPublishedManifestState("unreachable");
      setPublishedChecked(true);
    }, PUBLISHED_MANIFEST_GATE_MS);
    try {
      const published = await fetchPublishedManifest({ baseUrl });
      if (manifestLookupRef.current !== lookup) return false;

      // A first install or a different release can already have downloaded
      // assets. Check their exact keys once the published manifest is known.
      const registration = registrationRef.current;
      const installed = installedManifestRef.current;
      if (registration && installed?.releaseSha !== published.releaseSha) {
        const inventory = await requestFromServiceWorker(registration, {
          type: "pwa:get-state",
          checkManifestAssets: true,
          candidateHashes: published.assets.map((asset: { hash: string }) => asset.hash),
        });
        if (manifestLookupRef.current !== lookup) return false;
        if (inventory?.type === "pwa:state"
          && inventory.active?.releaseSha === installed?.releaseSha
          && installedManifestRef.current?.releaseSha === installed?.releaseSha
          && Array.isArray(inventory.storedHashes)) {
          setStoredHashes(new Set<string>(inventory.storedHashes));
        }
      }

      const gameMounted = Boolean(document.documentElement.dataset.pwaScreen);
      if (deferredManifestLookupRef.current === lookup || (gameMounted && !evaluateActivationSafety(readSafetyFromDocument()).safe)) {
        setManifestUnreachable(false);
        setPublishedManifestState("deferred");
        setDeferredPublishedManifest(published as Manifest);
        return true;
      }
      setPublishedManifest(published as Manifest);
      setManifestUnreachable(false);
      setManifestError(null);
      setPublishedManifestState("ready");
      return true;
    } catch (cause) {
      if (manifestLookupRef.current !== lookup) return false;
      setManifestUnreachable(true);
      setManifestError(String((cause as Error)?.message ?? cause));
      setPublishedManifestState("unreachable");
      return false;
    } finally {
      window.clearTimeout(watchdog);
      if (manifestLookupRef.current === lookup) setPublishedChecked(true);
    }
  }, [baseUrl]);

  // Boot: register the worker, learn what is installed, and look for a release.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setStandalone(isStandaloneDisplay(window));
      if (!isPwaSupported(window)) {
        setSupported(false);
        setRegistrationFailed(true);
        setRegistrationError("このブラウザーではゲームの保存機能を利用できません。");
        setPublishedManifestState("unsupported");
        return;
      }
      setSupported(true);
      setStandalone(isStandaloneDisplay(window));

      const store = createAssetStore({ caches: window.caches, scope: baseUrl });
      storeRef.current = store;

      const local = await readPwaBootState({
        register: () => registerServiceWorker(window, {
          baseUrl,
          onError: (cause: Error) => {
            if (!cancelled) setRegistrationError(`${cause?.name ?? "Error"}: ${cause?.message ?? cause}`);
          },
        }),
        readState: (registration: ServiceWorkerRegistration, options: { timeoutMs: number; signal: AbortSignal }) => requestFromServiceWorker(registration, { type: "pwa:get-state", checkManifestAssets: true }, options),
        readHashes: () => store.storedHashes(),
      });
      if (cancelled) return;
      registrationRef.current = local.registration;
      if (!registrationRef.current) {
        // API presence does not guarantee registration. A standalone first run
        // cannot commit a pack without a worker, so release the network game
        // instead of trapping the player behind an impossible download gate.
        if (!cancelled) {
          setSupported(false);
          setRegistrationFailed(true);
          setPublishedManifestState("unsupported");
          setPublishedChecked(true);
        }
        return;
      }

      const state = local.state;
      // Only accept a manifest that carries its asset list: everything below
      // plans repairs and update diffs from it, and a summary would both crash
      // the plan and make an update look like a full reinstall.
      if (Array.isArray(state?.active?.assets) && state.active.assets.length > 0) {
        installedManifestRef.current = state.active as Manifest;
        setInstalledManifest(installedManifestRef.current);
      }
      if (Array.isArray(state?.previous?.assets) && state.previous.assets.length > 0) {
        setPreviousManifest(state.previous as Manifest);
      }
      setRegistrationScope(registrationRef.current?.scope ?? null);

      setStoredHashes(local.hashes);
      // Capacity is advisory. A browser refusing its estimate must not block
      // a verified local generation or keep the player on a loading screen.
      void import("./pwaAssetStore.js").then((m) => m.estimateStorage(window.navigator))
        .then(value => { if (!cancelled) setStorage(value); }).catch(() => {});

      // Boot is complete once the local facts are known. A complete committed
      // pack can start while published metadata is still on the network; a
      // delayed candidate remains subject to the existing safe-screen deferral.
      // First installs and incomplete local packs still wait for metadata.
      if (!cancelled) setBooted(true);
      if (!cancelled) await loadPublishedManifest();
    })().catch((cause) => {
      if (!cancelled) { setBootFailure(true); setError(String(cause?.message ?? cause)); }
    }).finally(() => {
      if (!cancelled) setBooted(true);
    });
    return () => { cancelled = true; manifestLookupRef.current += 1; };
  }, [baseUrl, loadPublishedManifest, bootAttempt]);

  // How long the counts have stood still. A stalled transfer produces no
  // progress callbacks by definition, so the only way to notice one is to look
  // at the clock on our own schedule rather than waiting to be told.
  useEffect(() => {
    if (stalledSince == null || downloadState !== "running") return undefined;
    const timer = setInterval(
      () => setStalledSeconds(Math.round((Date.now() - stalledSince) / 1000)),
      1000,
    );
    // Cleared on the way out rather than on the way in, so the effect never
    // sets state during the render that scheduled it.
    return () => { clearInterval(timer); setStalledSeconds(0); };
  }, [downloadState, stalledSince]);

  // Chromium fires this instead of showing its own install affordance. Capturing
  // it lets the page offer a real install button; browsers that never fire it
  // get written instructions instead, so no engine is required.
  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as unknown as { prompt: () => Promise<unknown> });
      setInstallStatus("idle");
    };
    const onInstalled = () => { setInstallPrompt(null); setInstallStatus("added"); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // The game publishes activation-safety facts, and the save environment, on the
  // root element.
  useEffect(() => {
    const read = () => {
      setSafety(readSafetyFromDocument());
      setSaveEnvironment(readSaveEnvironmentFromDocument());
      setStorageHost(document.querySelector<HTMLElement>("[data-v100-pwa-storage]"));
      setCampaignStorageMenu(Boolean(document.querySelector(".v100-start-screen")));
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: [
      "data-pwa-screen", "data-pwa-battle-active", "data-pwa-result-saving", "data-pwa-save-mutation-pending", "data-pwa-maintenance-pending",
      "data-save-environment-kind", "data-save-environment-origin", "data-save-environment-scope",
      "data-save-environment-label", "data-save-environment-isolation",
    ] });
    return () => observer.disconnect();
  }, []);

  const targetManifest = (installedManifest ?? publishedManifest) as Manifest | null;

  const installPlan = useMemo(() => {
    if (!targetManifest) return null;
    const entries = (targetManifest.assets ?? []) as Array<{ path: string; hash: string }>;
    if (entries.length === 0) return null;
    const byPath = new Map<string, string>();
    for (const entry of entries) {
      if (storedHashes.has(entry.hash)) byPath.set(entry.path, entry.hash);
    }
    return planInstall(targetManifest, { storedHashesByPath: byPath });
  }, [storedHashes, targetManifest]);

  const updateEvaluation = useMemo(() => {
    if (!installedManifest || !publishedManifest) return null;
    return evaluateUpdate({ installedManifest, publishedManifest, storedHashes });
  }, [installedManifest, publishedManifest, storedHashes]);

  // A complete candidate pack with no matching active generation is not
  // playable. This is intentionally assessed only from the published manifest,
  // the worker state learned during boot, and verified cache hashes; it never
  // guesses while offline, so a committed rollback remains available.
  const commitRecovery = useMemo(() => assessCommitRecovery({
    activeManifest: installedManifest,
    publishedManifest,
    storedHashes,
  }), [installedManifest, publishedManifest, storedHashes]);

  // Mirrored into refs so the download callback can read the current values
  // without listing them as dependencies - rebuilding that callback mid-run
  // would swap the session out from under an in-flight transfer.
  useEffect(() => {
    installPlanRef.current = installPlan;
    installedManifestRef.current = installedManifest;
    storedHashesRef.current = storedHashes;
  }, [installPlan, installedManifest, storedHashes]);

  const phase = derivePwaPhase({
    supported,
    standalone,
    installedManifest,
    installPlan,
    downloadState,
    updateEvaluation,
    offerDismissed,
    commitRequired: commitRecovery.required,
    commitRecoveryBusy,
  });

  const downloadActive = phase === "installing" || phase === "committing";
  const activation = evaluateActivationSafety({ ...safety, downloadActive });

  const runDownload = useCallback(async (
    assets: Array<Record<string, unknown>>,
    manifest: Manifest,
    kind: "install" | "repair" | "update",
  ) => {
    // A repair can also activate a newer generation. Read the current game
    // state at the action boundary so a stale notice cannot discard a run.
    if (!evaluateActivationSafety(readSafetyFromDocument()).safe) return;
    const store = storeRef.current;
    if (!store) return;
    // Request protection on the player’s tap, before any asset writes.
    void persistStorage(window.navigator);
    setError(null);
    setDiagnostics(null);
    // Hold the safe screen before waiting for a worker activation; otherwise
    // the player could start a battle before the first download progress event.
    setDownloadState("running");
    const startedAt = Date.now();
    let lastProgressAt = startedAt;
    let lastCompleted = -1;
    let wasPaused = false;

    // An update must not run under a worker that answers asset requests from
    // the generation it is replacing. Promoting the waiting worker first is what
    // makes the download able to reach the network at all.
    let serviceWorkerState: string | null = null;
    if (kind === "update") {
      serviceWorkerState = await activateWaitingWorker(registrationRef.current, { windowRef: window });
    }

    const session = createAssetDownloadSession({
      assets,
      store,
      fetchAsset: createAssetFetcher({ baseUrl }),
      onProgress: (snapshot) => {
        if (snapshot.completedCount !== lastCompleted || (wasPaused && snapshot.state === "running")) {
          lastCompleted = snapshot.completedCount;
          lastProgressAt = Date.now();
        }
        wasPaused = snapshot.state === "paused";
        // Transport completion still needs shell warm, durable commit and
        // read-back. Only finalize's onCommitted may announce success.
        if (snapshot.state === "complete") setDownloadState("committing");
        else if (snapshot.state === "cancelled" || snapshot.state === "failed") setDownloadState("checking-download");
        else setDownloadState(snapshot.state);
        setProgress(describeProgress(snapshot, ASSET_CATEGORY_LABELS));
        setStalledSince(lastProgressAt);
      },
    });
    sessionRef.current = session;

    const recordDiagnostics = (
      failures: Array<Record<string, unknown>>,
      overrides: Record<string, unknown> = {},
    ) => {
      const plan = installPlanRef.current;
      setDiagnostics(describeFailureDiagnostics({
        kind,
        fromVersion: installedManifestRef.current?.version ?? null,
        toVersion: manifest.version,
        releaseSha: manifest.releaseSha,
        failures,
        startedAt,
        lastProgressAt,
        origin: window.location.origin,
        scope: registrationRef.current?.scope ?? baseUrl,
        standalone: isStandaloneDisplay(window),
        storedCount: storedHashesRef.current.size,
        storedBytes: plan?.satisfiedBytes ?? 0,
        pendingCount: plan?.pendingCount ?? 0,
        pendingBytes: plan?.pendingBytes ?? 0,
        serviceWorkerState,
        ...overrides,
      }));
    };

    let finalization: Promise<{ state: string; committed: boolean }> | null = null;
    const finalize = async (final: { state?: string } | null | undefined) => {
      // A double tap may join the same session promise. It must also join the
      // same commit, otherwise one completed retry can publish twice.
      if (finalization) return finalization;
      const task = finalizePwaDownload({
        final,
        manifest,
        registration: registrationRef.current,
        refreshStored,
        commitManifest: async (registration, candidate) => {
          try {
            return await requestFromServiceWorker(
              registration,
              { type: "pwa:commit-manifest", manifest: candidate },
              { timeoutMs: 60_000 },
            );
          } catch {
            return null;
          }
        },
        readActiveState: async (registration) => requestFromServiceWorker(registration, { type: "pwa:get-state" }),
        onIncomplete: async (incomplete) => {
          recordDiagnostics(session.getSnapshot().failures ?? []);
          setDownloadState(incomplete?.state ?? "failed");
        },
        onCommitFailed: async (response) => {
          recordDiagnostics(
            [{ path: "(manifest)", reason: "manifest-commit", status: 0, attempts: 1 }],
            { serviceWorkerState: String(response?.reason ?? serviceWorkerState ?? "commit-unconfirmed") },
          );
          setDownloadState("commit-failed");
        },
        onCommitted: async (_candidate, _response, activeState) => {
          // Keep refs current synchronously: a player may immediately invoke a
          // follow-up action before React has scheduled the mirroring effect.
          const active = (activeState?.active ?? manifest) as Manifest;
          installedManifestRef.current = active;
          setInstalledManifest(active);
          setPreviousManifest((activeState?.previous ?? null) as Manifest | null);
          setUpdateDismissed(false);
          setDiagnostics(null);
          setDownloadState("complete");
        },
      });
      finalization = task;
      try {
        const outcome = await task;
        // Keep successful completion sealed. Both returned failures and thrown
        // storage failures must allow a later retry to check the cache again.
        if (!outcome.committed) finalization = null;
        return outcome;
      } catch (cause) {
        finalization = null;
        throw cause;
      }
    };
    finalizeSessionRef.current = finalize;

    let final;
    try {
      final = await session.start();
    } catch (cause) {
      // A rejection here used to escape into an unhandled promise and leave the
      // screen exactly as it was, which read as "nothing happened".
      let failureMessage = String((cause as Error)?.message ?? cause);
      try { await refreshStored(); } catch (refreshCause) {
        // A secondary storage read failure must not hide the original failure
        // or prevent the retry UI from appearing.
        failureMessage += `\n保存内容の再確認にも失敗しました: ${String((refreshCause as Error)?.message ?? refreshCause)}`;
      }
      recordDiagnostics([{ path: "(session)", reason: "unknown", status: 0, attempts: 1 }]);
      setError(failureMessage);
      setDownloadState("failed");
      return;
    }
    try {
      await finalize(final);
    } catch (cause) {
      recordDiagnostics([{ path: "(manifest)", reason: "manifest-commit", status: 0, attempts: 1 }]);
      setError(String((cause as Error)?.message ?? cause));
      setDownloadState("commit-failed");
    }
  }, [baseUrl, refreshStored]);

  const startInstall = useCallback(() => {
    if (!targetManifest || !installPlan) return;
    // If a newer release exists while the active pack is partially missing,
    // repair directly into the published generation. Repairing the old
    // manifest first would download the same bytes and then require a second
    // update/commit step.
    if (publishedManifest && updateEvaluation?.available) {
      void runDownload(updateEvaluation.diff.downloadable, publishedManifest, "update");
      return;
    }
    void runDownload(installPlan.pending, targetManifest, installedManifest ? "repair" : "install");
  }, [installPlan, installedManifest, publishedManifest, runDownload, targetManifest, updateEvaluation]);

  const startUpdate = useCallback(() => {
    if (!publishedManifest || !updateEvaluation?.available) return;
    void runDownload(updateEvaluation.diff.downloadable, publishedManifest, "update");
  }, [publishedManifest, runDownload, updateEvaluation]);

  /**
   * After a commit acknowledgement failed, a reload can find a complete,
   * verified candidate pack before the worker has an active pointer to it. This
   * path deliberately performs only the pointer recovery: no session, fetcher,
   * asset write, cache clearing, or game/save mutation is involved.
   */
  const recoverCommittedPack = useCallback(() => {
    if (commitRecoveryRef.current) return;
    const candidate = publishedManifest as Manifest | null;
    if (!candidate) return;

    const task = (async () => {
      setError(null);
      setDiagnostics(null);
      setCommitRecoveryBusy(true);
      const startedAt = Date.now();
      const record = (reason: string) => setDiagnostics(describeFailureDiagnostics({
        kind: "commit-recovery",
        fromVersion: installedManifestRef.current?.version ?? null,
        toVersion: candidate.version,
        releaseSha: candidate.releaseSha,
        failures: [{ path: "(manifest)", reason, status: 0, attempts: 1 }],
        startedAt,
        lastProgressAt: startedAt,
        origin: window.location.origin,
        scope: registrationRef.current?.scope ?? baseUrl,
        standalone: isStandaloneDisplay(window),
        storedCount: storedHashesRef.current.size,
        storedBytes: 0,
        pendingCount: 0,
        pendingBytes: 0,
        serviceWorkerState: "commit-recovery",
      }));

      // Re-read the active state just before the write. If another context
      // already completed the commit, reflect it and avoid a duplicate commit.
      const before = await requestFromServiceWorker(registrationRef.current, { type: "pwa:get-state" });
      if (Array.isArray(before?.active?.assets) && before.active.assets.length > 0) {
        installedManifestRef.current = before.active as Manifest;
        setInstalledManifest(before.active as Manifest);
      }
      if (Array.isArray(before?.previous?.assets)) setPreviousManifest(before.previous as Manifest);
      if (manifestsEqual(before?.active, candidate)) {
        setDownloadState(null);
        return;
      }

      await recoverVerifiedPwaManifest({
        manifest: candidate,
        storedHashes: storedHashesRef.current,
        refreshStored,
        registration: registrationRef.current,
        commitManifest: async (registration, manifest) => requestFromServiceWorker(
          registration,
          { type: "pwa:commit-manifest", manifest },
          { timeoutMs: 60_000 },
        ),
        readActiveState: async (registration) => requestFromServiceWorker(registration, { type: "pwa:get-state" }),
        persistStorage: () => persistStorage(window.navigator),
        onIncomplete: async () => {
          record("cache-incomplete");
          setDownloadState("failed");
        },
        onCommitFailed: async (response) => {
          record("manifest-commit");
          setError(response?.reason === "active-mismatch"
            ? "保存済みデータの切り替えを確認できませんでした。"
            : null);
          setDownloadState("commit-failed");
        },
        onCommitted: async (_manifest, _response, activeState) => {
          const active = (activeState?.active ?? candidate) as Manifest;
          installedManifestRef.current = active;
          setInstalledManifest(active);
          setPreviousManifest((activeState?.previous ?? null) as Manifest | null);
          setUpdateDismissed(false);
          setDiagnostics(null);
          setDownloadState("complete");
        },
      });
    })().catch((cause) => {
      setError(String((cause as Error)?.message ?? cause));
      setDownloadState("commit-failed");
    }).finally(() => {
      commitRecoveryRef.current = null;
      setCommitRecoveryBusy(false);
    });
    commitRecoveryRef.current = task;
  }, [baseUrl, publishedManifest, refreshStored]);

  /** Retries only what did not finish, never what already verified. */
  const retryFailed = useCallback(() => {
    if (commitRecovery.required) {
      recoverCommittedPack();
      return;
    }
    void (async () => {
      const session = sessionRef.current;
      const finalize = finalizeSessionRef.current;
      if (!session || !finalize) {
        // After reopening, only the verified inventory survives the previous download.
        startInstall();
        return;
      }
      setError(null);
      setDiagnostics(null);
      try {
        const final = await session.retryFailed();
        await finalize(final);
      } catch (cause) {
        setError(String((cause as Error)?.message ?? cause));
        setDownloadState("failed");
      }
    })();
  }, [commitRecovery.required, recoverCommittedPack, startInstall]);

  const readMaintenancePack = useCallback(async () => {
    const local = await readPwaBootState({
      register: async () => registrationRef.current ?? {},
      readState: (registration: ServiceWorkerRegistration, options: { timeoutMs: number; signal: AbortSignal }) => registrationRef.current ? requestFromServiceWorker(registration, { type: "pwa:get-state" }, options) : Promise.resolve({ type: "pwa:state" }),
      readHashes: () => storeRef.current!.storedHashes(),
    });
    setStoredHashes(local.hashes);
  }, []);
  const clearAssets = useCallback(async () => {
    if (!evaluateActivationSafety({ ...readSafetyFromDocument(), downloadActive }).safe) return;
    document.documentElement.dataset.pwaMaintenancePending = "true";
    setMaintenance("clearing");
    try {
      if (registrationRef.current) {
        // The worker serializes this with commit and rollback. Clearing from
        // the page first could empty a candidate pack during its final check.
        const cleared = await requestFromServiceWorker(
          registrationRef.current,
          { type: "pwa:clear-assets" },
          { timeoutMs: 120_000 },
        );
        if (cleared?.type !== "pwa:assets-cleared") throw new Error("worker-clear-unconfirmed");
      } else {
        await storeRef.current?.clearAssets();
      }
      await readMaintenancePack();
      delete document.documentElement.dataset.pwaMaintenancePending;
      setMaintenance(null);
    } catch (cause) {
      setMaintenance("failed");
      setError(`アセットの削除を確認できませんでした: ${String((cause as Error)?.message ?? cause)}`);
    }
  }, [readMaintenancePack, downloadActive]);
  const confirmMaintenance = useCallback(async () => {
    setMaintenance("clearing");
    try {
      await readMaintenancePack();
      setError(null); delete document.documentElement.dataset.pwaMaintenancePending; setMaintenance(null);
    } catch { setMaintenance("failed"); }
  }, [readMaintenancePack]);

  // Bytes held that neither the active nor the rollback generation references.
  // Null until both manifests are known, because guessing from a partial view
  // would report every asset of an unknown generation as garbage.
  const orphanCount = useMemo(() => {
    if (!installedManifest) return null;
    const retained = new Set<string>();
    for (const manifest of [installedManifest, previousManifest]) {
      for (const asset of (manifest?.assets ?? []) as Array<{ hash: string }>) retained.add(asset.hash);
    }
    let orphans = 0;
    for (const hash of storedHashes) if (!retained.has(hash)) orphans += 1;
    return orphans;
  }, [installedManifest, previousManifest, storedHashes]);

  const playable = canPlayOffline({ phase, installPlan });
  const installCopy = describeInstall(installPlan, storage);
  const updateCopy = updateEvaluation ? describeUpdate(updateEvaluation, { formatBytes }) : null;
  const offerCopy = describeInstallOffer(targetManifest, { promptAvailable: Boolean(installPrompt) });
  const guidance = describeInstallGuidance({
    standalone,
    promptAvailable: Boolean(installPrompt),
    userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent,
  });

  const acceptInstallPrompt = useCallback(() => {
    const prompt = installPrompt;
    if (!prompt) return;
    setInstallPrompt(null);
    setInstallStatus("requested");
    void Promise.resolve(prompt.prompt()).catch(() => {});
  }, [installPrompt]);

  // Keep ownership and complete local content ahead of play. A verified
  // committed generation need not wait for its optional update check.
  // First installs, missing content and interrupted commits retain their gates.
  const settling = !bootFailure && (!booted || (supported && standalone && !publishedChecked && !(installedManifest && installPlan?.complete)));
  const blocking = bootFailure || settling
    || (registrationFailed && !registrationFailureAcknowledged)
    || phase === "install-offer"
    || phase === "download-complete"
    || phase === "download-incomplete"
    || phase === "commit-required"
    || phase === "committing"
    || (!playable && (phase === "install-required" || phase === "installing"));

  const verifiedBossDefeatPaths = verifiedPwaArtworkPaths({
    artworks: V100_BOSS_DEFEAT_ART, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedBossAttackPaths = verifiedPwaArtworkPaths({
    artworks: V100_BOSS_ATTACK_ART, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedManualImpactPaths = verifiedPwaArtworkPaths({
    artworks: V100_MANUAL_IMPACT_ART, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedParticleMaterialPaths = verifiedPwaArtworkPaths({
    artworks: V100_PARTICLE_MATERIAL_ART, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedKingExhaustPaths = verifiedPwaArtworkPaths({
    artworks: V100_KING_EXHAUST_ART, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedGuardImpactPaths = verifiedPwaArtworkPaths({
    artworks: V100_GUARD_IMPACT_ART, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedGuardActivationPaths = verifiedPwaArtworkPaths({
    artworks: V100_GUARD_ACTIVATION_ART, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedGroundFirePaths = verifiedPwaArtworkPaths({
    artworks: V100_GROUND_FIRE_BED_ART, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedBallisticMaterialPaths = verifiedPwaArtworkPaths({
    artworks: V100_BALLISTIC_MATERIAL_ART, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedBossFloorPaths = canUseVerifiedPwaArtwork({
    artwork: V100_BOSS_FLOOR_ART, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  }) ? V100_BOSS_FLOOR_ART.path : "";
  const verifiedBattleArtworkPaths = [verifiedBossDefeatPaths,verifiedBossAttackPaths,verifiedBossFloorPaths,verifiedManualImpactPaths,verifiedParticleMaterialPaths,verifiedKingExhaustPaths,verifiedGuardImpactPaths,verifiedGroundFirePaths,verifiedBallisticMaterialPaths,verifiedGuardActivationPaths].filter(Boolean).join('\n');
  const verifiedManualFoleyPaths = verifiedPwaArtworkPaths({
    artworks: { ...PWA_MANUAL_FOLEY_FILES, [PWA_PAN_GUARD_FILE.id]: PWA_PAN_GUARD_FILE }, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedBossCollapsePaths = verifiedPwaArtworkPaths({
    artworks: PWA_BOSS_COLLAPSE_FILES, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedGunFinishPaths = verifiedPwaArtworkPaths({
    artworks: {...PWA_GUN_FINISH_FILES,...PWA_HACHI_CROWBAR_FILES,...PWA_PISTOL_TAKE_FILES,...PWA_CHIHA_SALVO_FILES,...PWA_MANUAL_STRIKE_FILES}, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });
  const verifiedBossSkillPaths = verifiedPwaArtworkPaths({
    artworks: PWA_BOSS_SKILL_FILES, installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
    browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
  });

  // A newly published stylesheet must not fetch new art before update consent.
  useEffect(() => {
    const availability = {
      installedManifest, storedHashes, gameBlocked: blocking, baseUrl,
      browserPlayAccepted: offerDismissed && (!standalone || registrationFailureAcknowledged),
    };
    const ready = canUseVerifiedPwaArtwork({...availability,artwork:V100_UI_MATERIAL_ART});
    const dossiersReady = Object.values(V100_BOSS_DOSSIER_ART).every(artwork => canUseVerifiedPwaArtwork({...availability,artwork}));
    document.documentElement.dataset.pwaUiMaterials = ready ? "ready" : "deferred";
    document.documentElement.dataset.pwaBossDossiers = dossiersReady ? "ready" : "deferred";
    return () => {
      delete document.documentElement.dataset.pwaUiMaterials;
      delete document.documentElement.dataset.pwaBossDossiers;
    };
  }, [baseUrl, blocking, installedManifest, storedHashes, offerDismissed, standalone, registrationFailureAcknowledged]);

  // A delayed update check may finish after the committed generation started.
  // Keep its manifest pending during battle, story, or a save write. Applying it
  // on a safe screen preserves both update discovery and the active session.
  useEffect(() => {
    if (!deferredPublishedManifest) return;
    const timer = window.setTimeout(() => {
      const hasGameScreen = Boolean(document.documentElement.dataset.pwaScreen);
      const currentSafety = evaluateActivationSafety({
        ...readSafetyFromDocument(),
        downloadActive,
      });
      if (!blocking && (!hasGameScreen || !currentSafety.safe)) return;
      setPublishedManifest(deferredPublishedManifest);
      setDeferredPublishedManifest(null);
      setPublishedManifestState("ready");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [blocking, deferredPublishedManifest, downloadActive, safety]);

  const errorMessage = !error ? null
    : error.startsWith("アセットの削除を確認できませんでした:")
      ? "ゲームデータの削除が完了したか確認できませんでした。「保存内容を再確認」を押してください。"
      : bootFailure
        ? "保存中のゲームデータを読み取れませんでした。もう一度、保存内容を確認してください。"
        : downloadState === "commit-failed"
          ? "取得済みのゲームデータへの切り替えを確認できませんでした。もう一度、反映をお試しください。"
          : "ゲームデータの取得・保存が完了しませんでした。通信環境と空き容量を確認し、取得をやり直してください。";

  const gateStage = bootFailure ? "boot-failed" : settling ? "preparing"
    : registrationFailed && !registrationFailureAcknowledged ? "registration-failed" : phase;
  const homeLaunchHint = "ホーム画面のアイコンを開き、「ダウンロードを開始」をタップしてください。";
  const downloadLostConnection = downloadState === "failed" && diagnostics?.failures.length
    && diagnostics.failures.every(({ reason }) => ["network", "timeout", "stall"].includes(reason));
  const diagnosticText = formatFailureDiagnostics(diagnostics);
  const copyDiagnostics = diagnosticText && <CopyDiagnostics key={diagnosticText} text={diagnosticText} />;
  const storagePanel = <aside onClickCapture={onPwaControlClick} className={storageHost ? "pwa-storage pwa-storage-inline" : "pwa-notice pwa-storage"} role={storageHost ? "region" : "dialog"} aria-label={storageHost ? "アプリのデータ管理" : "データ管理"}>
    <h3>アプリの容量・更新</h3>
    {!standalone && guidance && <details className="pwa-return-install-help">
      <summary>ホーム画面で遊ぶ</summary>
      <div className="pwa-return-install-columns">
        <div>{addedToHomeScreen ? <p>{homeLaunchHint}</p> : <>
          {guidance.mode === "prompt" && <button type="button" className="pwa-primary" onClick={acceptInstallPrompt}>ホーム画面に追加する</button>}
          {installStatus === "requested" && <p>追加画面が出ないときは、下の手順を試してください。</p>}
          <InstallSteps steps={guidance.steps as Array<Record<string, unknown>>} />
        </>}</div>
        <p>{storageHost ? "続きから遊ぶには、「進行の保存」で先にセーブを書き出してください。" : "続きから遊ぶには、先に下の「セーブを書き出す」でバックアップを。"}追加したアプリで復元してください。保存先が別になる場合があります。</p>
      </div>
    </details>}
    <dl>
      <div><dt>端末に保存したバージョン</dt><dd>{installedManifest?.version ?? "未保存"}</dd></div>
      <div><dt>ひとつ前のバージョン</dt><dd>{previousManifest?.version ?? "なし"}</dd></div>
      <div><dt>保存済みのファイル</dt><dd>{storedHashes.size}件</dd></div>
      <div><dt>この版で使えるデータ</dt><dd>{installPlan ? `${installPlan.satisfied.length}件・${formatBytes(installPlan.satisfiedBytes ?? 0)}` : "未確認"}</dd></div>
      <div><dt>{installedManifest ? "不足・破損" : "オフライン未保存"}</dt><dd>{installPlan ? `${installPlan.pendingCount}件・${formatBytes(installPlan.pendingBytes)}` : "未保存"}</dd></div>
      {orphanCount != null && <div><dt>使われていないファイル</dt><dd>{orphanCount}件</dd></div>}
    </dl>
    <details><summary>保存先と診断情報</summary><dl>
      <div><dt>release SHA</dt><dd>{installedManifest?.releaseSha ?? "未インストール"}</dd></div>
      <div><dt>origin</dt><dd>{typeof window === "undefined" ? "確認中" : window.location.origin}</dd></div>
      <div><dt>scope</dt><dd>{registrationScope ?? baseUrl}</dd></div>
      {error && <div><dt>エラーの詳細</dt><dd style={{ overflowWrap: "anywhere" }}>{error}</dd></div>}
    </dl></details>
    {diagnostics && <div className="pwa-failure-summary"><p className="pwa-warning">直近の失敗：{diagnostics.kind}／{diagnostics.failureCount}件{diagnostics.failures[0] ? `／${diagnostics.failures[0].reason}` : ""}</p><div className="pwa-actions">{copyDiagnostics}<button type="button" onClick={() => setDiagnostics(null)}>診断を消去</button></div></div>}
    {saveEnvironment && <aside className="save-environment-badge" data-save-environment={saveEnvironment.kind} data-save-origin={saveEnvironment.origin} aria-label="セーブ保存環境"><span><b>{saveEnvironment.label}</b><code>{saveEnvironment.origin}</code></span><small>{saveEnvironment.storageScope}　{saveEnvironment.isolationNotice}</small></aside>}
    {errorMessage && <p role="alert" className="pwa-warning">{errorMessage}</p>}
    <p className="pwa-hint pwa-storage-save-safety">削除するのは、再ダウンロードできるゲーム本体です。セーブデータは保持されます。</p>
    {!activation.safe && <p className="pwa-hint">更新と削除は、会話・戦闘・保存を終えてから操作できます。</p>}
    <div className="pwa-actions">{phase === "repair-required" && installPlan && <button type="button" disabled={!activation.safe} onClick={startInstall}>不足分だけ再取得</button>}<button type="button" disabled={!activation.safe} onClick={() => { void loadPublishedManifest(); }}>更新を確認</button><button type="button" disabled={!activation.safe} onClick={() => { void clearAssets(); }}>アセットを削除</button>{!storageHost && <button type="button" data-ui-sound="cancel" onClick={() => setShowStorage(false)}>閉じる</button>}</div>
  </aside>;
  return (
    <>
      {!blocking && <PwaGunFinishPathsContext.Provider value={verifiedGunFinishPaths}><PwaBossSkillPathsContext.Provider value={verifiedBossSkillPaths}><PwaBossCollapsePathsContext.Provider value={verifiedBossCollapsePaths}><PwaManualFoleyPathsContext.Provider value={verifiedManualFoleyPaths}><PwaBattleArtworkPathsContext.Provider value={verifiedBattleArtworkPaths}>{children}</PwaBattleArtworkPathsContext.Provider></PwaManualFoleyPathsContext.Provider></PwaBossCollapsePathsContext.Provider></PwaBossSkillPathsContext.Provider></PwaGunFinishPathsContext.Provider>}
      {maintenance && <div className="pwa-maintenance" onClickCapture={onPwaControlClick} role="alertdialog" aria-modal="true" aria-label="アプリデータの確認"><section><h2>{maintenance === "clearing" ? "アプリのデータを確認しています" : "削除の完了を確認できませんでした"}</h2><p>確認が終わるまで、この画面でお待ちください。セーブデータは保持しています。</p>{maintenance === "failed" && <button type="button" onClick={() => { void confirmMaintenance(); }}>保存内容を再確認</button>}</section></div>}

      {blocking && (
        <section className="pwa-gate" data-pwa-stage={gateStage} onClickCapture={onPwaControlClick} role="dialog" aria-label="ゲームデータの準備" aria-live="polite">
          <div className="pwa-gate-panel" data-home-added={phase === "install-offer" && addedToHomeScreen || undefined}>
            {gateStage !== "install-offer" && <header className="pwa-edition-heading"><h1>西新世紀末物語</h1><span>スマホ版・ゲーム本体の保存</span></header>}
            {bootFailure && <><h2>保存中のゲームデータを確認できませんでした</h2><p role="alert">データは削除していません。もう一度、保存内容を確認してください。</p><button type="button" className="pwa-primary" onClick={() => { setBooted(false); setBootFailure(false); setPublishedChecked(false); setError(null); setBootAttempt(value => value + 1); }}>保存内容を再確認</button></>}

            {!bootFailure && !settling && phase === "install-required" && !installCopy && (
              <>
                <h2>ゲームデータを準備できません</h2>
                <p className="pwa-warning" role="alert">
                  {manifestUnreachable
                    ? "通信を確認して「再試行」を押してください。"
                    : "配信データを確認しています。"}
                </p>
                {manifestUnreachable && manifestError && <details><summary>エラーの詳細</summary><p style={{ overflowWrap: "anywhere" }}>{manifestError}</p></details>}
                <button type="button" className="pwa-primary" onClick={() => {
                  // Retries in place: no navigation, no reload.
                  void (async () => {
                    setManifestUnreachable(false);
                    await loadPublishedManifest();
                  })();
                }}>再試行</button>
              </>
            )}

            {settling && (
              <p className="pwa-hint" role="status">配信データを確認しています…</p>
            )}

            {!bootFailure && !settling && registrationFailed && !registrationFailureAcknowledged && (
              <>
                <h2>スマホに保存する準備ができませんでした</h2>
                <p role="alert">ゲームデータはまだダウンロードできていません。</p>
                <p>アプリ内で開いている場合は、iPhoneはChromeかSafari、AndroidはChromeでこのURLを開き直してください。</p>
                <p className="pwa-hint" style={{ overflowWrap: "anywhere" }}>{baseUrl}</p>
                {registrationError && <details><summary>エラーの詳細</summary><p style={{ overflowWrap: "anywhere" }}>{registrationError}</p></details>}
                <div className="pwa-actions"><button type="button" className="pwa-primary" onClick={() => {
                  setBooted(false); setBootFailure(false); setRegistrationFailed(false);
                  setRegistrationError(null); setRegistrationFailureAcknowledged(false); setPublishedChecked(false);
                  setBootAttempt(value => value + 1);
                }}>保存の準備をやり直す</button></div>
                <div className="pwa-actions pwa-secondary-actions"><button type="button" onClick={beginBrowserPlay} disabled={browserPlayPending} aria-busy={browserPlayPending || undefined}>保存せずに試す</button></div>
              </>
            )}

            {gateStage === "install-offer" && (
              <>
                <header className="pwa-install-cover">
                  <h1>西新世紀末物語</h1>
                  <p>{offerCopy?.body ?? "保存後は通信なしで遊べます。"}</p>
                  {offerCopy && <p className="pwa-install-size" aria-label={offerCopy.sizeLine ?? undefined}><span>ダウンロード容量：</span><strong>{formatBytes(offerCopy.totalBytes)}</strong></p>}
                </header>
                <div className="pwa-install-overview">
                  <h2>{addedToHomeScreen ? "ホーム画面に追加しました" : offerCopy?.headline ?? "ホーム画面に追加"}</h2>
                  {addedToHomeScreen && <p>{homeLaunchHint}</p>}
                  {!offerCopy && (manifestUnreachable ? <>
                    <p className="pwa-warning" role="alert">ダウンロード容量を確認できませんでした。通信を確認して、もう一度お試しください。</p>
                    {manifestError && <details><summary>エラーの詳細</summary><p style={{ overflowWrap: "anywhere" }}>{manifestError}</p></details>}
                    <div className="pwa-actions"><button type="button" onClick={() => { void loadPublishedManifest(); }}>容量を再確認</button></div>
                  </> : <p className="pwa-hint" role="status">ダウンロードする容量を確認しています…</p>)}
                  {!addedToHomeScreen && guidance && <>
                    {guidance.mode === "prompt" ? <>
                      <p>追加したアイコンを開くと、ゲームをダウンロードできます。</p>
                      <button type="button" className="pwa-primary" onClick={acceptInstallPrompt}>ホーム画面に追加する</button>
                    </> : <div className="pwa-install-guidance" data-install-platform={guidance.platform}><InstallSteps steps={guidance.steps as Array<Record<string, unknown>>} /></div>}
                    {guidance.platform === "iphone" && <details className="pwa-hint"><summary>追加がうまくいかないとき</summary><p>「ウェブアプリとして開く」が出たらオンにしてください。</p><p>「ホーム画面に追加」が見つからない場合は、ChromeかSafariでこのURLを開いてください。</p></details>}
                  </>}
                  <div className="pwa-install-alternative">
                    <button type="button" onClick={beginBrowserPlay} disabled={browserPlayPending} aria-busy={browserPlayPending || undefined}>{browserPlayPending ? "起動しています…" : "ブラウザで遊ぶ"}</button>
                    <small>{offerCopy?.skipHint ?? "通信が必要です"}</small>
                  </div>
                </div>
              </>
            )}

            {phase === "download-complete" && (
              <>
                <h2>ダウンロードが完了しました</h2>
                <p className="pwa-progress-line">
                  {installedManifest?.assets?.length ?? storedHashes.size}件・
                  {formatBytes(distinctDownloadBytes(installedManifest?.assets ?? []))}を保存しました
                </p>
                <p className="pwa-hint">次回からはダウンロードなしで起動できます。</p>
                <button type="button" className="pwa-primary" onClick={() => setDownloadState(null)}>
                  ゲームを始める
                </button>
              </>
            )}

            {phase === "commit-required" && (
              <>
                <h2>ダウンロードは完了しています</h2>
                <p>「保存済みデータを反映」を押してください。再ダウンロードは不要です。</p>
                <button type="button" className="pwa-primary" onClick={recoverCommittedPack}>保存済みデータを反映</button>
              </>
            )}
            {phase === "committing" && (
              <>
                <h2>保存済みデータを反映しています</h2>
                <p className="pwa-hint" role="status">保存が終わるまで、この画面でお待ちください。</p>
              </>
            )}

            {!bootFailure && phase === "install-required" && installPlan && installCopy && (
              <>
                <h2>{installCopy.headline}</h2>
                <ul>
                  <li className="pwa-plan-capacity">
                    <small>{installCopy.capacityPrefix}{installPlan.pendingCount}件・</small>
                    <strong>{formatBytes(installPlan.pendingBytes)}</strong>
                    <span>をこの端末へ保存します</span>
                  </li>
                </ul>
                {installCopy.warning && <p className="pwa-warning" role="alert">{installCopy.warning}</p>}
                <p className="pwa-hint">{installCopy.wifiHint}</p>
                <button type="button" className="pwa-primary" onClick={startInstall}>
                  {installCopy.actionLabel}
                </button>
              </>
            )}

            {phase === "installing" && downloadState === "checking-download" && (
              <h2 role="status">保存できた分を確認しています…</h2>
            )}
            {phase === "installing" && downloadState !== "checking-download" && progress && (
              <>
                <h2>{downloadState === "paused" ? "ダウンロードを一時停止中" : "ゲームデータをダウンロード中"}</h2>
                <p className="pwa-progress-line"><small>{progress.countLine}・</small><strong>{progress.byteLine}</strong></p>
                {downloadState === "running" && progress.categoryLine && <p className="pwa-hint">{progress.categoryLine}</p>}
                {progress.failedLine && <p className="pwa-warning">{progress.failedLine}</p>}
                {/*
                  Large assets take a long time to arrive, verify and store, and
                  during that the counts do not move. Saying so is the difference
                  between "working" and "frozen"; without it the only honest
                  reading of a still screen is that the app has died.
                */}
                {downloadState === "running" && stalledSeconds >= 12 && (
                  <p className="pwa-hint" role="status">
                    大きなデータを取得・検証中です（最終進捗から{stalledSeconds}秒）。
                    中断しても続きから再開できます。
                  </p>
                )}
                <div className="pwa-progress-track" role="progressbar"
                  aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
                  <div className="pwa-progress-fill" style={{ width: `${progress.percent}%` }} />
                </div>
                <div className="pwa-actions">
                  {downloadState === "running" && (
                    <button type="button" onClick={() => sessionRef.current?.pause()}>一時停止</button>
                  )}
                  {downloadState === "paused" && (
                    <button type="button" onClick={() => sessionRef.current?.resume()}>再開</button>
                  )}
                  <button type="button" onClick={() => sessionRef.current?.cancel()}>中断</button>
                </div>
              </>
            )}

            {phase === "download-incomplete" && (
              <>
                <h2>
                  {downloadState === "cancelled" ? "ダウンロードを中断しました"
                    : downloadState === "commit-failed" ? "保存はできましたが、切り替えに失敗しました"
                      : downloadLostConnection ? "通信できませんでした" : "ダウンロードが完了しませんでした"}
                </h2>
                <p className="pwa-hint">
                  {downloadState === "commit-failed" ? "ゲームデータは端末に残っています。もう一度お試しください。"
                    : downloadLostConnection ? "通信が戻ったら、残りのデータをダウンロードできます。"
                    : "保存した分はそのまま使えます。続きからダウンロードできます。"}
                </p>
                {downloadState !== "commit-failed" && progress?.remainingLine && <p className="pwa-progress-line">{progress.remainingLine}</p>}
                <div className="pwa-actions">
                  <button type="button" className="pwa-primary" onClick={retryFailed}>
                    {commitRecovery.required || downloadState === "commit-failed" ? "保存を確認する" : "ダウンロードを再開"}
                  </button>
                </div>
                {diagnostics && diagnostics.failures.length > 0 && (
                  <details>
                    <summary>ダウンロードの詳細</summary>
                    <ul className="pwa-failure-list">
                      {diagnostics.failures.slice(0, 6).map((failure) => (
                        <li key={failure.path}>
                          <code>{failure.path}</code>
                          <span>{failure.label}{failure.status ? `／HTTP ${failure.status}` : ""}・{failure.attempts}回試行</span>
                        </li>
                      ))}
                      {diagnostics.failures.length > 6 && (
                        <li><span>ほか {diagnostics.failures.length - 6} 件</span></li>
                      )}
                    </ul>
                    {copyDiagnostics}
                  </details>
                )}
                <div className="pwa-actions pwa-secondary-actions">
                  {/* The old version keeps working while an update is unresolved. */}
                  <button type="button" onClick={() => setDownloadState(null)}>あとにする</button>
                </div>
              </>
            )}

            {errorMessage && <p className="pwa-warning" role="alert">{errorMessage}</p>}
            {error && <details><summary>エラーの詳細</summary><p style={{ overflowWrap: "anywhere" }}>{error}</p></details>}
          </div>
        </section>
      )}

      {/* Keep pending notices until a safe screen, without covering active play. */}
      <div className="pwa-notice-stack">
      {!blocking && phase === "repair-required" && installPlan && activation.safe && !repairDismissed && (
        <aside className="pwa-notice pwa-repair" onClickCapture={onPwaControlClick} role="status">
          <p>保存済みデータのうち{installPlan.pendingCount}件・{formatBytes(installPlan.pendingBytes)}が不足しています</p>
          <div className="pwa-actions"><button type="button" disabled={!activation.safe} onClick={startInstall}>不足分だけ再取得</button><button type="button" data-ui-sound="cancel" onClick={() => setRepairDismissed(true)}>今はしない</button></div>
        </aside>
      )}

      {!blocking && phase === "update-available" && updateCopy && !updateDismissed && activation.safe && (
        <aside className="pwa-notice pwa-update" onClickCapture={onPwaControlClick} role="status">
          <p className="pwa-update-headline">{updateCopy.headline}</p>
          <p className="pwa-update-size">{updateCopy.downloadLine}</p>
          <p className="pwa-hint">{updateCopy.fileLine}・{updateCopy.wifiHint}</p>
          <div className="pwa-actions">
            <button type="button" className="pwa-primary" disabled={!activation.safe} onClick={startUpdate}>
              更新をダウンロード
            </button>
            <button type="button" data-ui-sound="cancel" onClick={() => setUpdateDismissed(true)}>今はしない</button>
          </div>
        </aside>
      )}

      {!blocking && supported && !storageHost && !campaignStorageMenu && showStorage && storagePanel}
      </div>

      {!blocking && supported && storageHost && createPortal(storagePanel, storageHost)}
      {!blocking && supported && !storageHost && !campaignStorageMenu && (DATA_SCREENS.has(String(safety.screen ?? "title")) || showStorage) && <>
        <button type="button" className="pwa-storage-toggle" data-ui-sound={showStorage ? "cancel" : "navigate"} onClickCapture={onPwaControlClick} onClick={() => setShowStorage(open => !open)}>データ管理</button>
      </>}
    </>
  );
}
