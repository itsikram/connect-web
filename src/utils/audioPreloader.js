import config from '../config/config.json';
import ringtones from '../config/ringtones.json';
import { NOTIFICATION_SOUNDS } from '../config/notificationSounds';
import { normalizeRingtoneId } from './normalizeRingtoneId';
import { getAudioContext } from './audioUnlock';
import { isCallBusy, onCallBusyChange } from './callSession';

/**
 * Audio Preloader Service
 * Preloads all notification sounds and ringtones on window load
 * to ensure they're ready to play even when tab is not focused
 */
class AudioPreloader {
    constructor() {
        this.audioCache = new Map(); // Store preloaded audio elements
        this.bufferCache = new Map(); // Store decoded AudioBuffer for WebAudio playback
        this.activeBufferSources = new Map(); // Active AudioBufferSourceNodes keyed by normalized src
        this.preloadingInProgress = false;
        this.preloadComplete = false;
        this.preloadPromise = null;
    }

    // Normalize a source to an absolute URL to keep keys consistent
    _normalizeSrc(src) {
        try {
            return new URL(src, typeof window !== 'undefined' ? window.location.href : src).href;
        } catch (e) {
            return src;
        }
    }

    /**
     * Preload all audio files
     */
    async preloadAll() {
        if (this.preloadComplete) {
            return Promise.resolve();
        }

        if (this.preloadingInProgress && this.preloadPromise) {
            return this.preloadPromise;
        }

        this.preloadingInProgress = true;
        this.preloadPromise = this._doPreload();
        return this.preloadPromise;
    }

    async _doPreload() {
        const audioFiles = new Set();

        // Add notification sounds (default + the per-connection choices)
        if (config?.defaultNotificationSound) {
            audioFiles.add(config.defaultNotificationSound);
        }
        NOTIFICATION_SOUNDS.forEach((sound) => {
            if (sound.src) audioFiles.add(sound.src);
        });

        // Add calling beep
        if (config?.callingBeep) {
            audioFiles.add(config.callingBeep);
        }

        // Add all ringtones
        ringtones.forEach(ringtone => {
            if (ringtone.src) {
                audioFiles.add(ringtone.src);
            }
        });

        console.log('🔊 Preloading audio files:', Array.from(audioFiles));

        const preloadPromises = Array.from(audioFiles).map(src => this._preloadAudio(src));

        // Also attempt to fetch & decode audio into AudioBuffers for more reliable background playback
        const decodePromises = Array.from(audioFiles).map(async (src) => {
            try {
                const context = getAudioContext();
                if (!context) return null;
                const key = this._normalizeSrc(src);
                // If already decoded, skip
                if (this.bufferCache.has(key)) return this.bufferCache.get(key);

                // Try fetching the file as arrayBuffer
                const res = await fetch(src, {cache: 'force-cache'}).catch(() => null);
                if (!res || !res.ok) return null;
                const arrayBuffer = await res.arrayBuffer().catch(() => null);
                if (!arrayBuffer) return null;

                // decodeAudioData supports Promise in modern browsers, but keep fallback
                const decoded = await new Promise((resolve) => {
                    context.decodeAudioData(
                        arrayBuffer,
                        (buf) => resolve(buf),
                        () => resolve(null)
                    );
                });

                if (decoded) {
                    this.bufferCache.set(key, decoded);
                    console.log(`🔉 Decoded audio buffer: ${src}`);
                }

                return decoded;
            } catch (err) {
                // ignore decode failures
                return null;
            }
        });

        try {
            await Promise.allSettled([...preloadPromises, ...decodePromises]);
            this.preloadComplete = true;
            console.log('✅ Audio preloading complete');
        } catch (error) {
            console.warn('⚠️ Some audio files failed to preload:', error);
        } finally {
            this.preloadingInProgress = false;
        }
    }

    /**
     * Preload a single audio file
     */
    _preloadAudio(src) {
        return new Promise((resolve, reject) => {
            // Check if already cached
            if (this.audioCache.has(src)) {
                resolve(this.audioCache.get(src));
                return;
            }

            const audio = new Audio();
            audio.preload = 'auto';
            audio.volume = 1.0;
            
            let timeoutId;
            let isResolved = false;
            
            // Set up event handlers
            const handleCanPlay = () => {
                if (isResolved) return;
                isResolved = true;
                clearTimeout(timeoutId);
                audio.removeEventListener('canplaythrough', handleCanPlay);
                audio.removeEventListener('error', handleError);
                audio.removeEventListener('abort', handleError);
                audio.removeEventListener('loadstart', handleLoadStart);
                this.audioCache.set(src, audio);
                console.log(`✅ Preloaded: ${src}`);
                resolve(audio);
            };

            const handleError = (error) => {
                if (isResolved) return;
                isResolved = true;
                clearTimeout(timeoutId);
                audio.removeEventListener('canplaythrough', handleCanPlay);
                audio.removeEventListener('error', handleError);
                audio.removeEventListener('abort', handleError);
                audio.removeEventListener('loadstart', handleLoadStart);
                
                // Don't log timeout as error since it's expected behavior
                if (error.message !== 'Preload timeout') {
                    console.warn(`⚠️ Failed to preload: ${src}`, error);
                }
                
                // Still cache it so we can try to use it later
                this.audioCache.set(src, audio);
                resolve(audio);
            };

            const handleLoadStart = () => {
                console.log(`🔄 Loading: ${src}`);
            };

            audio.addEventListener('canplaythrough', handleCanPlay, { once: true });
            audio.addEventListener('error', handleError, { once: true });
            audio.addEventListener('abort', handleError, { once: true });
            audio.addEventListener('loadstart', handleLoadStart, { once: true });

            // Set source and start loading
            audio.src = src;
            audio.load();

            // Increase timeout to 30 seconds and handle it gracefully
            timeoutId = setTimeout(() => {
                if (!isResolved && !this.audioCache.has(src)) {
                    // Check if audio has started loading (readyState > 0)
                    if (audio.readyState > 0) {
                        console.log(`⏱️ Audio loading in progress: ${src} (readyState: ${audio.readyState})`);
                        // Consider it successful if it has started loading
                        handleCanPlay();
                    } else {
                        console.log(`⏱️ Preload timeout for: ${src} - will load on demand`);
                        handleError(new Error('Preload timeout'));
                    }
                }
            }, 30000); // Increased from 10 to 30 seconds
        });
    }

    /**
     * Get a preloaded audio element (creates a clone for independent playback)
     */
    getAudio(src) {
        const cached = this.audioCache.get(src);
        if (cached) {
            // Clone the audio element for independent playback
            // This allows multiple simultaneous plays
            const clone = cached.cloneNode();
            clone.src = src;
            clone.volume = cached.volume;
            clone.preload = 'auto';
            return clone;
        }

        // Preload may still be in progress; create on demand without warning
        const audio = new Audio(src);
        audio.preload = 'auto';
        audio.volume = 1.0;
        return audio;
    }

    /**
     * Get notification sound audio element
     */
    getNotificationSound(soundSrc = null) {
        const src = soundSrc || config?.defaultNotificationSound;
        if (!src) {
            console.warn('Notification sound not configured');
            return null;
        }
        return this.getAudio(src);
    }

    /**
     * Get ringtone audio element
     */
    getRingtone(ringtoneId = null) {
        let src = config?.callingBeep; // Default fallback
        const normalizedId = normalizeRingtoneId(ringtoneId);

        const ringtone = ringtones.find(r => r.id === normalizedId);
        if (ringtone?.src) {
            src = ringtone.src;
        }

        if (!src) {
            console.warn('Ringtone not configured');
            return null;
        }

        return this.getAudio(src);
    }

    /**
     * Check whether a decoded AudioBuffer exists for a source
     */
    hasBuffer(src) {
        const key = this._normalizeSrc(src);
        return this.bufferCache.has(key);
    }

    /**
     * Play decoded AudioBuffer via Web Audio API (returns the created source node)
     */
    playBuffer(src, { loop = true } = {}) {
        try {
            const key = this._normalizeSrc(src);
            const buffer = this.bufferCache.get(key);
            if (!buffer) return null;
            const context = getAudioContext();
            if (!context) return null;

            // Ensure context is resumed
            if (context.state === 'suspended') {
                context.resume().catch(() => {});
            }

            const source = context.createBufferSource();
            source.buffer = buffer;
            source.loop = !!loop;
            source.connect(context.destination);
            source.start(0);

            // Track active source(s) so they can be stopped later
            const list = this.activeBufferSources.get(key) || [];
            list.push(source);
            this.activeBufferSources.set(key, list);

            return source;
        } catch (err) {
            console.warn('playBuffer failed for', src, err);
            return null;
        }
    }

    /**
     * Stop all active buffer sources for a given src
     */
    stopBuffer(src) {
        try {
            const key = this._normalizeSrc(src);
            const list = this.activeBufferSources.get(key) || [];
            list.forEach((s) => {
                try { s.stop(); } catch (_) {}
                try { s.disconnect(); } catch (_) {}
            });
            this.activeBufferSources.delete(key);
        } catch (err) {
            // ignore
        }
    }

    /**
     * Play notification sound (handles background playback)
     */
    /**
     * @param {string|null} [soundSrc] a sound from config/notificationSounds;
     *   omitted = the default notification sound.
     */
    async playNotificationSound(soundSrc = null) {
        const audio = this.getNotificationSound(soundSrc);
        if (!audio) return;

        try {
            // Ensure audio is ready, but don't block too long
            if (audio.readyState < 2) {
                try {
                    await new Promise((resolve, reject) => {
                        const timeout = setTimeout(() => {
                            // Don't reject on timeout - audio might still be playable
                            // Just resolve and try to play anyway
                            resolve();
                        }, 5000); // Increased from 2 to 5 seconds
                        
                        const handleCanPlay = () => {
                            clearTimeout(timeout);
                            resolve();
                        };
                        
                        const handleError = () => {
                            clearTimeout(timeout);
                            reject(new Error('Load error'));
                        };
                        
                        // If already loaded enough, resolve immediately
                        if (audio.readyState >= 2) {
                            clearTimeout(timeout);
                            resolve();
                            return;
                        }
                        
                        audio.addEventListener('canplaythrough', handleCanPlay, { once: true });
                        audio.addEventListener('canplay', handleCanPlay, { once: true }); // Also listen for canplay as fallback
                        audio.addEventListener('error', handleError, { once: true });
                        
                        // If audio hasn't started loading, trigger load
                        if (audio.readyState === 0) {
                            audio.load();
                        }
                    });
                } catch (loadError) {
                    // If load fails, still try to play - might work
                    console.warn('Audio load warning (will still attempt playback):', loadError);
                }
            }

            audio.currentTime = 0;
            audio.muted = false;
            audio.volume = 1.0;
            
            // Try to play
            await audio.play();
        } catch (error) {
            // Only log if it's not a timeout (timeout is handled gracefully above)
            if (error.message !== 'Timeout') {
                console.warn('Failed to play notification sound:', error);
            }
            // Try again when tab becomes visible
            if (error.name === 'NotAllowedError' && document.hidden) {
                const handleVisibilityChange = () => {
                    if (document.visibilityState === 'visible') {
                        audio.play().catch(e => console.warn('Retry play failed:', e));
                        document.removeEventListener('visibilitychange', handleVisibilityChange);
                    }
                };
                document.addEventListener('visibilitychange', handleVisibilityChange);
            }
        }
    }

    /**
     * Check if preloading is complete
     */
    isReady() {
        return this.preloadComplete;
    }

    /**
     * Check if preloading is in progress
     */
    get isPreloading() {
        return this.preloadingInProgress;
    }
}

// Create singleton instance
const audioPreloader = new AudioPreloader();

// Auto-start preloading on module load (when window is available)
if (typeof window !== 'undefined') {
    // Function to start preloading. Never while a call rings or connects:
    // fetching and decoding every ringtone competes with the call's set-up
    // (the first click on a page is often "Accept").
    const startPreloading = () => {
        // Add a small delay to ensure page is fully rendered
        setTimeout(() => {
            if (isCallBusy()) {
                const stop = onCallBusyChange((busy) => {
                    if (busy) return;
                    stop();
                    startPreloading();
                });
                return;
            }
            audioPreloader.preloadAll().catch(err => console.warn('Audio preload error:', err));
        }, 1000);
    };

    // Start preloading on first user interaction (most reliable)
    const handleUserInteraction = () => {
        if (!audioPreloader.isReady() && !audioPreloader.isPreloading) {
            console.log('🎵 Starting audio preload on user interaction');
            startPreloading();
        }
        // Remove listeners after first interaction
        document.removeEventListener('click', handleUserInteraction);
        document.removeEventListener('touchstart', handleUserInteraction);
        document.removeEventListener('keydown', handleUserInteraction);
    };

    // Add user interaction listeners
    document.addEventListener('click', handleUserInteraction, { once: true, passive: true });
    document.addEventListener('touchstart', handleUserInteraction, { once: true, passive: true });
    document.addEventListener('keydown', handleUserInteraction, { once: true });
}

export default audioPreloader;
