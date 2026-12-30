var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import EventEmitter from './event-emitter.js';
import { Scope } from './scope.js';
function setWebAudioSessionPlayback() {
    const navigator = globalThis.navigator;
    if (!(navigator === null || navigator === void 0 ? void 0 : navigator.audioSession))
        return;
    try {
        navigator.audioSession.type = 'playback';
    }
    catch (e) {
        console.warn('Setting navigator.audioSession.type failed:', e);
    }
}
/**
 * A Web Audio buffer player emulating the behavior of an HTML5 Audio element.
 *
 * Note: This class does not manage blob: URLs. If you pass a blob: URL to setSrc(),
 * you are responsible for revoking it when done. The Player class (player.ts) handles
 * blob URL lifecycle management automatically.
 *
 * AudioContext ownership: if no AudioContext is passed to the constructor, the player
 * creates its own and closes it in destroy(). A caller-supplied AudioContext is never
 * closed by the player -- the caller owns it (it may be shared with other players or
 * an app's own audio graph) and is responsible for closing it.
 */
class WebAudioPlayer extends EventEmitter {
    constructor(audioContext) {
        super();
        this.bufferNode = null;
        this.playStartTime = 0;
        this.playbackPosition = 0;
        this._muted = false;
        // The volume to restore on unmute. Only meaningful while muted: the gain is 0
        // then, but `volume` keeps reporting this, like HTMLMediaElement.volume. While
        // unmuted the gain node's own value is the single source of truth.
        this.volumeBeforeMute = 1;
        this._playbackRate = 1;
        this._duration = undefined;
        this.buffer = null;
        this.currentSrc = '';
        this.paused = true;
        // Like an HTMLMediaElement, play() before the audio has loaded waits for it:
        // `paused` is already false, but the buffer node is only started on 'canplay'
        this.waiting = false;
        this.crossOrigin = null;
        this.seeking = false;
        this.autoplay = false;
        this.error = null;
        // Owns only the one-shot 'ended' listener registered in stopAt() below (the
        // raw-acquisition ESLint ban requires it go through Scope); disposed in
        // destroy(). Everything else in this class is cleaned up manually because
        // it isn't a DOM/timer/observer resource the ban covers.
        this.scope = new Scope();
        // The stop scheduled by stopAt(), while it is still pending. Cleared as soon
        // as it stops being pending -- either because it fired, or because something
        // else (an explicit pause, a seek, a rate change) stopped the buffer node
        // first; the playbackRate setter then schedules it again on the new node.
        // `cancel` removes the 'ended' listener and its Scope disposer.
        this.scheduledStop = null;
        // A stopAt() target carried through a playback rate of 0 or a wait for the
        // audio to load, where the stop can't be scheduled because playback doesn't
        // advance. Scheduled by playUntil() once it does, dropped like scheduledStop.
        this.haltedStopTime = null;
        /** Subscribe to an event. Returns an unsubscribe function. */
        this.addEventListener = this.on;
        /** Unsubscribe from an event */
        this.removeEventListener = this.un;
        this._destroyed = false;
        // Guards the src setter's async fetch/decode chain: each src assignment (and
        // destroy()) bumps the generation, so a stale chain can never apply its
        // decoded buffer -- even when the same URL is assigned again later.
        this.srcGeneration = 0;
        this.srcFetchAbort = null;
        setWebAudioSessionPlayback();
        this.ownsAudioContext = !audioContext;
        this.audioContext = audioContext || new AudioContext();
        this.gainNode = this.audioContext.createGain();
        this.gainNode.connect(this.audioContext.destination);
    }
    load() {
        return __awaiter(this, void 0, void 0, function* () {
            return;
        });
    }
    /** For compatibility with HTMLMediaElement.remove(). Delegates to destroy(). */
    remove() {
        this.destroy();
    }
    /** Clean up all resources. Idempotent — safe to call multiple times. */
    destroy() {
        var _a;
        if (this._destroyed)
            return;
        this._destroyed = true;
        // Tear down the stopAt() 'ended' listener, if any is pending
        this.scope.dispose();
        this.scheduledStop = null;
        this.haltedStopTime = null;
        this.waiting = false;
        // Invalidate and abort any in-flight fetch/decode chain
        this.srcGeneration++;
        (_a = this.srcFetchAbort) === null || _a === void 0 ? void 0 : _a.abort();
        this.srcFetchAbort = null;
        this.currentSrc = '';
        // Stop and disconnect buffer node
        if (this.bufferNode) {
            this.bufferNode.onended = null;
            try {
                this.bufferNode.stop();
            }
            catch (_b) {
                // Ignore InvalidStateError if node already stopped
            }
            this.bufferNode.disconnect();
            this.bufferNode = null;
        }
        // Disconnect gain node
        this.gainNode.disconnect();
        // Close the audio context, but only if this player created it: a
        // caller-supplied context may be shared and stays open (the caller owns it).
        // close() returns a promise; catch the rejection if already closed. Guard
        // with a typeof check for mock environments where close may not exist.
        if (this.ownsAudioContext && typeof this.audioContext.close === 'function') {
            Promise.resolve(this.audioContext.close.call(this.audioContext)).catch(() => undefined);
        }
        // Clear buffer reference
        this.buffer = null;
        // Clear all event listeners
        this.unAll();
    }
    get src() {
        return this.currentSrc;
    }
    set src(value) {
        var _a;
        // Like HTMLMediaElement, a new source stops playback and rewinds (but emits
        // 'pause', so listeners don't stay "playing"). A pending stopAt() is dropped,
        // or its late 'ended' would move the position back to the old stop time.
        // A play() that came before the first source goes on waiting for this one.
        const wasPlaying = !this.paused && !(this.waiting && !this.currentSrc && value);
        if (wasPlaying)
            this._pause();
        if (!this.waiting)
            this.cancelScheduledStop();
        const rewound = this.playbackPosition !== 0;
        this.playbackPosition = 0;
        this.currentSrc = value;
        this._duration = undefined;
        this.buffer = null;
        // A new load starts with a clean slate, like HTMLMediaElement.error
        this.error = null;
        // Invalidate any in-flight fetch/decode chain for a previous assignment.
        // A generation check (not a URL comparison) so that re-setting the SAME
        // URL (A -> B -> A) can't let the stale first chain apply its result, and
        // abort the previous network request outright instead of just ignoring it.
        const generation = ++this.srcGeneration;
        (_a = this.srcFetchAbort) === null || _a === void 0 ? void 0 : _a.abort();
        this.srcFetchAbort = null;
        // Emit only now: a listener may set another source or destroy the player
        if (wasPlaying)
            this.emit('pause');
        if (rewound)
            this.emit('timeupdate');
        if (generation !== this.srcGeneration)
            return;
        if (!value) {
            this.emit('emptied');
            return;
        }
        const abortController = new AbortController();
        this.srcFetchAbort = abortController;
        fetch(value, { signal: abortController.signal })
            .then((response) => {
            if (response.status >= 400) {
                throw new Error(`Failed to fetch ${value}: ${response.status} (${response.statusText})`);
            }
            return response.arrayBuffer();
        })
            .then((arrayBuffer) => {
            if (generation !== this.srcGeneration)
                return null;
            return this.audioContext.decodeAudioData(arrayBuffer);
        })
            .then((audioBuffer) => {
            if (generation !== this.srcGeneration)
                return;
            this.buffer = audioBuffer;
            this.emit('loadedmetadata');
            this.emit('canplay');
            if (this.waiting) {
                const stopTime = this.haltedStopTime;
                this.waiting = false;
                this.paused = true;
                this.playUntil(stopTime);
            }
            else if (this.autoplay) {
                this.play();
            }
        })
            .catch((err) => {
            if (generation !== this.srcGeneration)
                return; // stale request lost the race
            // Emit error for proper error handling
            console.error('WebAudioPlayer load error:', err);
            const error = err instanceof Error ? err : new Error(String(err));
            this.error = error;
            // Nothing is left to wait for
            if (this.waiting)
                this.pause();
            if (generation !== this.srcGeneration)
                return;
            this.emit('error', error);
        });
    }
    _play() {
        if (!this.paused)
            return;
        this.paused = false;
        // Without a source there is nothing to wait for if the duration is known:
        // the position then advances silently (e.g. a waveform drawn from peaks only)
        // After a failed load there is nothing to wait for either
        if (!this.buffer && !this.error && (this.currentSrc || !this.duration)) {
            this.waiting = true;
            return;
        }
        // Clean up old buffer node completely before creating new one
        if (this.bufferNode) {
            this.bufferNode.onended = null;
            this.bufferNode.disconnect();
        }
        this.bufferNode = this.audioContext.createBufferSource();
        if (this.buffer) {
            this.bufferNode.buffer = this.buffer;
        }
        else if (this.duration) {
            // A node without a buffer ends right away: loop a sample of silence, up to the end of the track
            this.bufferNode.buffer = this.audioContext.createBuffer(1, 1, this.audioContext.sampleRate);
            this.bufferNode.loop = true;
        }
        this.bufferNode.playbackRate.value = this._playbackRate;
        this.bufferNode.connect(this.gainNode);
        let currentPos = this.playbackPosition;
        if (currentPos >= this.duration || currentPos < 0) {
            currentPos = 0;
            this.playbackPosition = 0;
        }
        this.bufferNode.start(this.audioContext.currentTime, currentPos);
        this.playStartTime = this.audioContext.currentTime;
        this.bufferNode.onended = () => {
            if (!this.paused && this.duration - this.currentTime < 0.01) {
                this.pause();
                this.emit('ended');
            }
        };
        this.stopSilenceAtEnd();
    }
    /** The silence played when there is no audio is endless: stop it at the end of the track, or at an earlier stopAt() */
    stopSilenceAtEnd() {
        if (!this.bufferNode || this.buffer || this.paused || this.waiting || !this.duration || !this._playbackRate)
            return;
        const stop = this.scheduledStop;
        const stopTime = (stop === null || stop === void 0 ? void 0 : stop.node) === this.bufferNode ? Math.min(stop.time, this.duration) : this.duration;
        const delay = (stopTime - this.currentTime) / this._playbackRate;
        this.bufferNode.stop(this.audioContext.currentTime + Math.max(0, delay));
    }
    /** Start playing, and stop at the given time if there is one */
    playUntil(stopTime) {
        this._play();
        if (stopTime == null)
            return;
        // At a rate of 0 the stop would be infinitely far away, which
        // AudioBufferSourceNode.stop() rejects: keep it until the rate changes
        if (this._playbackRate > 0)
            this.stopAt(stopTime);
        else
            this.haltedStopTime = stopTime;
    }
    _pause() {
        // Stopping the node below fires 'ended' on it, which a pending stopAt()
        // would otherwise mistake for its own scheduled stop and use to clamp the
        // position to the stop time -- i.e. pausing mid-region would jump the
        // playhead to the end of the region. Only a pause BEFORE the stop position
        // is such an outside interruption: at or past it the node has already
        // stopped on schedule, and this is the end-of-playback bookkeeping of that
        // very stop (the node's own 'ended' handler pauses at the end of the track,
        // in the same dispatch where the stopAt() listener clamps the position), so
        // the scheduled stop must survive it and finalize.
        if (this.scheduledStop && this.currentTime < this.scheduledStop.time) {
            this.cancelScheduledStop();
        }
        this.haltedStopTime = null;
        this.playbackPosition = this.currentTime;
        this.paused = true;
        this.waiting = false;
        // Clear onended before stopping to prevent spurious 'ended' event
        if (this.bufferNode) {
            this.bufferNode.onended = null;
            try {
                this.bufferNode.stop();
            }
            catch (_a) {
                // Ignore InvalidStateError if node already stopped
            }
        }
    }
    play() {
        return __awaiter(this, void 0, void 0, function* () {
            if (!this.paused)
                return;
            // An AudioContext created without a user gesture starts suspended
            // (autoplay policy); starting a buffer node on it "plays" silently.
            // Not awaited: the context clock doesn't advance while suspended, so the
            // node start below is queued correctly, and 'play' stays synchronous.
            if (this.audioContext.state === 'suspended' && typeof this.audioContext.resume === 'function') {
                this.audioContext.resume().catch(() => undefined);
            }
            this._play();
            this.emit('play');
        });
    }
    pause() {
        if (this.paused)
            return;
        this._pause();
        this.emit('pause');
    }
    /** Drop a pending stopAt(), so its 'ended' listener can no longer clamp the position */
    cancelScheduledStop() {
        var _a;
        (_a = this.scheduledStop) === null || _a === void 0 ? void 0 : _a.cancel();
        this.scheduledStop = null;
        this.haltedStopTime = null;
    }
    stopAt(timeSeconds) {
        if (this.waiting) {
            this.cancelScheduledStop();
            this.haltedStopTime = timeSeconds;
            return;
        }
        const currentBufferNode = this.bufferNode;
        if (!currentBufferNode)
            return;
        // Only one stop can be pending at a time: this one supersedes any earlier one
        this.cancelScheduledStop();
        // At a rate of 0 (or negative), playback doesn't advance forward toward the stop, so
        // scheduling on the AudioContext clock would pass Infinity/NaN (or a reversed delay)
        // to stop(). Keep it until the rate changes (same as playUntil()).
        if (this._playbackRate <= 0) {
            this.haltedStopTime = timeSeconds;
            return;
        }
        // The stop is scheduled on the AudioContext clock, so convert the remaining
        // media time to real time via the playback rate
        const delay = (timeSeconds - this.currentTime) / this._playbackRate;
        // A stop time already in the past would make AudioScheduledSourceNode.stop()
        // throw a RangeError -- clamp to "now" (stop immediately) instead.
        currentBufferNode.stop(this.audioContext.currentTime + Math.max(0, delay));
        const cancel = this.scope.listen(currentBufferNode, 'ended', () => {
            // Ignore an 'ended' that isn't this scheduled stop: _pause() cancels the
            // pending stop before stopping the node, so an explicit pause, a seek or
            // a rate change lands here with nothing scheduled. (Cancelling during
            // the node's own 'ended' dispatch would also skip this listener
            // outright, which is why _pause() spares a stop that already fired.)
            const scheduled = this.scheduledStop;
            if ((scheduled === null || scheduled === void 0 ? void 0 : scheduled.node) !== currentBufferNode)
                return;
            this.scheduledStop = null;
            // Prunes the (already self-removed, `once: true`) listener's disposer
            // from the scope, so repeated stopAt() calls don't pile them up
            scheduled.cancel();
            if (currentBufferNode === this.bufferNode) {
                this.bufferNode = null;
                this.pause();
                // The 'ended' event fires with some latency, so clamp the reported
                // position to the exact stop time
                this.playbackPosition = Math.min(timeSeconds, this.duration);
                this.emit('timeupdate');
            }
        }, { once: true });
        this.scheduledStop = { node: currentBufferNode, time: timeSeconds, cancel };
        this.stopSilenceAtEnd();
    }
    setSinkId(deviceId) {
        return __awaiter(this, void 0, void 0, function* () {
            const ac = this.audioContext;
            return ac.setSinkId(deviceId);
        });
    }
    get playbackRate() {
        return this._playbackRate;
    }
    set playbackRate(value) {
        var _a, _b;
        const changed = value !== this._playbackRate;
        const wasPlaying = !this.paused && !this.waiting;
        // The node is replaced below, which would drop a pending stopAt(): the stop
        // belongs to the playback, not to the rate, so it is scheduled again on the new node
        const stopTime = wasPlaying ? ((_b = (_a = this.scheduledStop) === null || _a === void 0 ? void 0 : _a.time) !== null && _b !== void 0 ? _b : this.haltedStopTime) : null;
        if (wasPlaying)
            this._pause();
        this._playbackRate = value;
        // _play() starts a new buffer node at the new rate; while paused, the
        // next _play() does
        if (wasPlaying)
            this.playUntil(stopTime);
        // Like an HTMLMediaElement, report a change of rate: Player's
        // playback-rate state is only updated from this event
        if (changed)
            this.emit('ratechange');
    }
    get currentTime() {
        return this.paused || this.waiting
            ? this.playbackPosition
            : this.playbackPosition + (this.audioContext.currentTime - this.playStartTime) * this._playbackRate;
    }
    set currentTime(value) {
        const wasPlaying = !this.paused && !this.waiting;
        if (wasPlaying)
            this._pause();
        // A seek drops a pending stop, also one that waits for the audio
        else if (this.waiting)
            this.cancelScheduledStop();
        this.playbackPosition = value;
        // Like an HTMLMediaElement, seeking to the end finishes the playback;
        // _play() would start over from the beginning
        const finished = wasPlaying && this.duration > 0 && value >= this.duration;
        if (wasPlaying && !finished)
            this._play();
        // Seeks in a buffer player are instantaneous, so 'seeked' follows
        // 'seeking' immediately. Without it, Player's seeking-state bridge
        // (set true on 'seeking', cleared only on 'seeked') sticks forever.
        this.emit('seeking');
        this.emit('seeked');
        this.emit('timeupdate');
        // Unless a listener above has started playing again
        if (finished && this.paused) {
            this.emit('pause');
            this.emit('ended');
        }
    }
    get duration() {
        var _a, _b;
        return (_a = this._duration) !== null && _a !== void 0 ? _a : (((_b = this.buffer) === null || _b === void 0 ? void 0 : _b.duration) || 0);
    }
    set duration(value) {
        this._duration = value;
        this.stopSilenceAtEnd();
    }
    get volume() {
        // Unmuted, read the gain node itself -- an app may also write `gain.value`
        // directly via getGainNode(), and that must stay in sync with what is reported
        return this._muted ? this.volumeBeforeMute : this.gainNode.gain.value;
    }
    set volume(value) {
        if (this._muted) {
            // Stay silent; the new volume takes effect on unmute
            this.volumeBeforeMute = value;
        }
        else {
            this.gainNode.gain.value = value;
        }
        this.emit('volumechange');
    }
    get muted() {
        return this._muted;
    }
    set muted(value) {
        if (this._muted === value)
            return;
        this._muted = value;
        // Mute through the gain value rather than by disconnecting the gain node,
        // so routing an app attached via getGainNode() (e.g. filters) survives
        if (value) {
            this.volumeBeforeMute = this.gainNode.gain.value;
            this.gainNode.gain.value = 0;
        }
        else {
            this.gainNode.gain.value = this.volumeBeforeMute;
        }
        // An HTMLMediaElement reports a mute change as 'volumechange', the event
        // Player reads its muted state from
        this.emit('volumechange');
    }
    canPlayType(mimeType) {
        return /^(audio|video)\//.test(mimeType);
    }
    /**
     * Get the GainNode used to play the audio. Can be used to attach filters.
     *
     * Volume and mute are applied through this node's `gain.value` (0 while muted),
     * never by changing its connections, so custom routing set up on it is preserved.
     */
    getGainNode() {
        return this.gainNode;
    }
    /** Get decoded audio */
    getChannelData() {
        const channels = [];
        if (!this.buffer)
            return channels;
        const numChannels = this.buffer.numberOfChannels;
        for (let i = 0; i < numChannels; i++) {
            channels.push(this.buffer.getChannelData(i));
        }
        return channels;
    }
    /**
     * Imitate `HTMLElement.removeAttribute` for compatibility with `Player`.
     */
    removeAttribute(attrName) {
        switch (attrName) {
            case 'src':
                this.src = '';
                break;
            case 'playbackRate':
                this.playbackRate = 0;
                break;
            case 'currentTime':
                this.currentTime = 0;
                break;
            case 'duration':
                this.duration = 0;
                break;
            case 'volume':
                this.volume = 0;
                break;
            case 'muted':
                this.muted = false;
                break;
        }
    }
}
export default WebAudioPlayer;
