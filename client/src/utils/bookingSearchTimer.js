/**
 * Shared countdown and search-extension timing helpers synchronized across:
 * - ProviderFindingPage (full-screen radar + live countdown + extension dialog)
 * - ActiveBookingPill (homepage floating pill live countdown)
 */

export const formatCountdown = (remainingMs) => {
  const safeMs = Math.max(0, Number(remainingMs) || 0);
  const totalSec = Math.ceil(safeMs / 1000);
  if (totalSec >= 3600) {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export const formatDurationLabel = (seconds) => {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total >= 60 && total % 60 === 0) {
    const mins = total / 60;
    return `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
  }
  if (total >= 60) {
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${mins}m ${secs}s`;
  }
  return `${total} ${total === 1 ? 'second' : 'seconds'}`;
};

export const computeServerClockOffsetMs = (serverTimeIso) => {
  if (!serverTimeIso) return 0;
  const serverMs = new Date(serverTimeIso).getTime();
  if (!Number.isFinite(serverMs)) return 0;
  return serverMs - Date.now();
};

export const getSearchTimerSnapshot = (booking, nowMs = Date.now()) => {
  if (!booking) {
    return {
      mode: 'NONE',
      remainingMs: 0,
      remainingLabel: '',
      deadlineReached: false,
      extensionsUsed: 0,
      maxExtensions: 0,
      extensionsRemaining: 0,
      extensionDurationSeconds: 120,
      extensionDurationLabel: '2 minutes',
      canExtend: false,
    };
  }

  const extensionsUsed = Math.max(0, Number(booking.extensionsUsed ?? booking.searchExtensionsUsed ?? 0));
  const maxExtensions = Math.max(0, Number(booking.maxExtensions ?? booking.searchMaxExtensions ?? 0));
  const extensionsRemaining = Math.max(
    0,
    Number(
      booking.extensionsRemaining !== undefined
        ? booking.extensionsRemaining
        : maxExtensions - extensionsUsed
    )
  );
  const extensionDurationSeconds = Math.max(
    30,
    Number(booking.extensionDurationSeconds ?? booking.searchExtensionDurationSeconds ?? 120)
  );
  const extensionDurationLabel = formatDurationLabel(extensionDurationSeconds);

  const matchState = booking.matchState || '';
  const searchPhase = booking.searchPhase || '';

  if (
    booking.status === 'pending' &&
    (matchState === 'AWAITING_EXTENSION_DECISION' || searchPhase === 'AWAITING_EXTENSION_DECISION')
  ) {
    const deadlineMs = booking.searchDecisionExpiresAt
      ? new Date(booking.searchDecisionExpiresAt).getTime()
      : 0;
    const remainingMs = deadlineMs > 0 ? Math.max(0, deadlineMs - nowMs) : 0;
    return {
      mode: 'AWAITING_EXTENSION_DECISION',
      remainingMs,
      remainingLabel: deadlineMs > 0 ? formatCountdown(remainingMs) : '',
      deadlineReached: deadlineMs > 0 && remainingMs <= 0,
      extensionsUsed,
      maxExtensions,
      extensionsRemaining,
      extensionDurationSeconds,
      extensionDurationLabel,
      canExtend: extensionsRemaining > 0,
    };
  }

  if (
    booking.status === 'pending' &&
    (matchState === 'SEARCHING' || searchPhase === 'SEARCHING') &&
    booking.searchExpiresAt
  ) {
    const deadlineMs = new Date(booking.searchExpiresAt).getTime();
    if (Number.isFinite(deadlineMs)) {
      const remainingMs = Math.max(0, deadlineMs - nowMs);
      return {
        mode: 'SEARCHING',
        remainingMs,
        remainingLabel: formatCountdown(remainingMs),
        deadlineReached: remainingMs <= 0,
        extensionsUsed,
        maxExtensions,
        extensionsRemaining,
        extensionDurationSeconds,
        extensionDurationLabel,
        canExtend: extensionsRemaining > 0,
      };
    }
  }

  return {
    mode: 'NONE',
    remainingMs: 0,
    remainingLabel: '',
    deadlineReached: false,
    extensionsUsed,
    maxExtensions,
    extensionsRemaining,
    extensionDurationSeconds,
    extensionDurationLabel,
    canExtend: false,
  };
};
