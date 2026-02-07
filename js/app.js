// ============================================================
// Nature Simulation - Main Application
// ============================================================

(function () {
    'use strict';

    // --- WebGL Renderer ---
    class Renderer {
        constructor(canvas) {
            this.canvas = canvas;
            this.gl = canvas.getContext('webgl2', {
                antialias: true,
                alpha: false,
                preserveDrawingBuffer: false
            });

            if (!this.gl) {
                throw new Error('WebGL2 is not supported');
            }

            this.programs = {};
            this.currentProgram = null;
            this.startTime = performance.now() / 1000;
            this.quadBuffer = null;

            this._initQuad();
        }

        _initQuad() {
            const gl = this.gl;
            const vertices = new Float32Array([
                -1, -1, 1, -1, -1, 1,
                -1, 1, 1, -1, 1, 1
            ]);
            this.quadBuffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
        }

        compileShader(source, type) {
            const gl = this.gl;
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);

            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                const info = gl.getShaderInfoLog(shader);
                gl.deleteShader(shader);
                throw new Error('Shader compile error: ' + info);
            }
            return shader;
        }

        createProgram(name, fragSource) {
            const gl = this.gl;
            const vertShader = this.compileShader(VERTEX_SHADER, gl.VERTEX_SHADER);
            const fragShader = this.compileShader(fragSource, gl.FRAGMENT_SHADER);

            const program = gl.createProgram();
            gl.attachShader(program, vertShader);
            gl.attachShader(program, fragShader);
            gl.bindAttribLocation(program, 0, 'a_position');
            gl.linkProgram(program);

            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
                const info = gl.getProgramInfoLog(program);
                gl.deleteProgram(program);
                throw new Error('Program link error: ' + info);
            }

            gl.deleteShader(vertShader);
            gl.deleteShader(fragShader);

            this.programs[name] = {
                program: program,
                uniforms: {
                    u_time: gl.getUniformLocation(program, 'u_time'),
                    u_resolution: gl.getUniformLocation(program, 'u_resolution')
                }
            };
        }

        useProgram(name) {
            this.currentProgram = this.programs[name];
            this.gl.useProgram(this.currentProgram.program);
        }

        resize() {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const w = this.canvas.clientWidth * dpr;
            const h = this.canvas.clientHeight * dpr;

            if (this.canvas.width !== w || this.canvas.height !== h) {
                this.canvas.width = w;
                this.canvas.height = h;
                this.gl.viewport(0, 0, w, h);
            }
        }

        render() {
            const gl = this.gl;
            const prog = this.currentProgram;
            if (!prog) return;

            const time = performance.now() / 1000 - this.startTime;

            gl.uniform1f(prog.uniforms.u_time, time);
            gl.uniform2f(prog.uniforms.u_resolution, this.canvas.width, this.canvas.height);

            gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
            gl.enableVertexAttribArray(0);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

            gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
    }

    // --- Ambient Audio ---
    class AmbientAudio {
        constructor() {
            this.ctx = null;
            this.masterGain = null;
            this.currentNodes = [];
            this.muted = false;
            this.initialized = false;
        }

        init() {
            if (this.initialized) return;
            this.ctx = new (window.AudioContext || window.webkitAudioContext)();
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.value = 0.3;
            this.masterGain.connect(this.ctx.destination);
            this.initialized = true;
        }

        _createNoise(type) {
            const ctx = this.ctx;
            const bufferSize = ctx.sampleRate * 4;
            const buffer = ctx.createBuffer(2, bufferSize, ctx.sampleRate);

            for (let ch = 0; ch < 2; ch++) {
                const data = buffer.getChannelData(ch);
                if (type === 'white') {
                    for (let i = 0; i < bufferSize; i++) {
                        data[i] = Math.random() * 2 - 1;
                    }
                } else if (type === 'brown') {
                    let last = 0;
                    for (let i = 0; i < bufferSize; i++) {
                        const white = Math.random() * 2 - 1;
                        data[i] = (last + 0.02 * white) / 1.02;
                        last = data[i];
                        data[i] *= 3.5;
                    }
                } else if (type === 'pink') {
                    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
                    for (let i = 0; i < bufferSize; i++) {
                        const white = Math.random() * 2 - 1;
                        b0 = 0.99886 * b0 + white * 0.0555179;
                        b1 = 0.99332 * b1 + white * 0.0750759;
                        b2 = 0.96900 * b2 + white * 0.1538520;
                        b3 = 0.86650 * b3 + white * 0.3104856;
                        b4 = 0.55000 * b4 + white * 0.5329522;
                        b5 = -0.7616 * b5 - white * 0.0168980;
                        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
                        b6 = white * 0.115926;
                    }
                }
            }

            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            return source;
        }

        _fadeOut(duration) {
            return new Promise(resolve => {
                const now = this.ctx.currentTime;
                this.currentNodes.forEach(n => {
                    if (n.gain) {
                        n.gain.gain.setValueAtTime(n.gain.gain.value, now);
                        n.gain.gain.linearRampToValueAtTime(0, now + duration);
                    }
                });
                setTimeout(() => {
                    this.currentNodes.forEach(n => {
                        if (n.source) {
                            try { n.source.stop(); } catch (e) { /* ignore */ }
                        }
                    });
                    this.currentNodes = [];
                    resolve();
                }, duration * 1000);
            });
        }

        async playScene(sceneName) {
            if (!this.initialized) return;
            if (this.ctx.state === 'suspended') {
                await this.ctx.resume();
            }

            await this._fadeOut(0.8);

            const fadeIn = 1.5;
            const now = this.ctx.currentTime;

            switch (sceneName) {
                case 'ocean':
                    this._playOcean(now, fadeIn);
                    break;
                case 'sky':
                    this._playSky(now, fadeIn);
                    break;
                case 'river':
                    this._playRiver(now, fadeIn);
                    break;
                case 'starnight':
                    this._playStarnight(now, fadeIn);
                    break;
            }
        }

        _playOcean(now, fadeIn) {
            const ctx = this.ctx;

            // Brown noise for waves
            const noise = this._createNoise('brown');
            const filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 400;
            filter.Q.value = 0.5;

            // Slow volume modulation for wave rhythm
            const lfo = ctx.createOscillator();
            lfo.frequency.value = 0.08;
            const lfoGain = ctx.createGain();
            lfoGain.gain.value = 0.15;
            lfo.connect(lfoGain);

            const gain = ctx.createGain();
            gain.gain.value = 0;
            gain.gain.linearRampToValueAtTime(0.6, now + fadeIn);
            lfoGain.connect(gain.gain);

            noise.connect(filter);
            filter.connect(gain);
            gain.connect(this.masterGain);

            noise.start();
            lfo.start();

            // Higher frequency layer
            const noise2 = this._createNoise('white');
            const filter2 = ctx.createBiquadFilter();
            filter2.type = 'bandpass';
            filter2.frequency.value = 2000;
            filter2.Q.value = 0.3;

            const gain2 = ctx.createGain();
            gain2.gain.value = 0;
            gain2.gain.linearRampToValueAtTime(0.08, now + fadeIn);

            noise2.connect(filter2);
            filter2.connect(gain2);
            gain2.connect(this.masterGain);
            noise2.start();

            this.currentNodes = [
                { source: noise, gain: gain },
                { source: noise2, gain: gain2 },
                { source: lfo, gain: null }
            ];
        }

        _playSky(now, fadeIn) {
            const ctx = this.ctx;

            const noise = this._createNoise('pink');
            const filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 800;
            filter.Q.value = 0.3;

            const gain = ctx.createGain();
            gain.gain.value = 0;
            gain.gain.linearRampToValueAtTime(0.25, now + fadeIn);

            noise.connect(filter);
            filter.connect(gain);
            gain.connect(this.masterGain);
            noise.start();

            // Gentle wind gusts
            const lfo = ctx.createOscillator();
            lfo.frequency.value = 0.15;
            const lfoGain = ctx.createGain();
            lfoGain.gain.value = 0.08;
            lfo.connect(lfoGain);
            lfoGain.connect(gain.gain);
            lfo.start();

            this.currentNodes = [
                { source: noise, gain: gain },
                { source: lfo, gain: null }
            ];
        }

        _playRiver(now, fadeIn) {
            const ctx = this.ctx;

            // Babbling brook - white noise through bandpass
            const noise = this._createNoise('white');
            const filter = ctx.createBiquadFilter();
            filter.type = 'bandpass';
            filter.frequency.value = 3000;
            filter.Q.value = 0.5;

            const gain = ctx.createGain();
            gain.gain.value = 0;
            gain.gain.linearRampToValueAtTime(0.2, now + fadeIn);

            noise.connect(filter);
            filter.connect(gain);
            gain.connect(this.masterGain);
            noise.start();

            // Lower rumble
            const noise2 = this._createNoise('brown');
            const filter2 = ctx.createBiquadFilter();
            filter2.type = 'lowpass';
            filter2.frequency.value = 300;

            const gain2 = ctx.createGain();
            gain2.gain.value = 0;
            gain2.gain.linearRampToValueAtTime(0.35, now + fadeIn);

            noise2.connect(filter2);
            filter2.connect(gain2);
            gain2.connect(this.masterGain);
            noise2.start();

            // Faster modulation for rippling
            const lfo = ctx.createOscillator();
            lfo.frequency.value = 0.5;
            const lfoGain = ctx.createGain();
            lfoGain.gain.value = 0.06;
            lfo.connect(lfoGain);
            lfoGain.connect(gain.gain);
            lfo.start();

            this.currentNodes = [
                { source: noise, gain: gain },
                { source: noise2, gain: gain2 },
                { source: lfo, gain: null }
            ];
        }

        _playStarnight(now, fadeIn) {
            const ctx = this.ctx;

            // Very quiet night ambience
            const noise = this._createNoise('brown');
            const filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 200;

            const gain = ctx.createGain();
            gain.gain.value = 0;
            gain.gain.linearRampToValueAtTime(0.15, now + fadeIn);

            noise.connect(filter);
            filter.connect(gain);
            gain.connect(this.masterGain);
            noise.start();

            // Cricket-like high frequencies
            const noise2 = this._createNoise('white');
            const filter2 = ctx.createBiquadFilter();
            filter2.type = 'bandpass';
            filter2.frequency.value = 5000;
            filter2.Q.value = 5;

            const gain2 = ctx.createGain();
            gain2.gain.value = 0;
            gain2.gain.linearRampToValueAtTime(0.03, now + fadeIn);

            // Pulsing for cricket effect
            const lfo = ctx.createOscillator();
            lfo.frequency.value = 3;
            const lfoGain = ctx.createGain();
            lfoGain.gain.value = 0.02;
            lfo.connect(lfoGain);
            lfoGain.connect(gain2.gain);

            noise2.connect(filter2);
            filter2.connect(gain2);
            gain2.connect(this.masterGain);
            noise2.start();
            lfo.start();

            this.currentNodes = [
                { source: noise, gain: gain },
                { source: noise2, gain: gain2 },
                { source: lfo, gain: null }
            ];
        }

        toggleMute() {
            this.muted = !this.muted;
            if (this.masterGain) {
                const now = this.ctx.currentTime;
                this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
                this.masterGain.gain.linearRampToValueAtTime(this.muted ? 0 : 0.3, now + 0.3);
            }
            return this.muted;
        }
    }

    // --- Application ---
    class NatureApp {
        constructor() {
            this.canvas = document.getElementById('canvas');
            this.renderer = new Renderer(this.canvas);
            this.audio = new AmbientAudio();
            this.currentScene = 'ocean';
            this.transitioning = false;
            this.uiTimeout = null;
            this.animFrameId = null;

            this._initShaders();
            this._initUI();
            this._hideLoading();
            this._startRender();
        }

        _initShaders() {
            const scenes = {
                ocean: OCEAN_SHADER,
                sky: SKY_SHADER,
                river: RIVER_SHADER,
                starnight: STARNIGHT_SHADER
            };

            for (const [name, source] of Object.entries(scenes)) {
                this.renderer.createProgram(name, source);
            }

            this.renderer.useProgram(this.currentScene);
        }

        _initUI() {
            const btns = document.querySelectorAll('.scene-btn');
            btns.forEach(btn => {
                btn.addEventListener('click', () => {
                    const scene = btn.dataset.scene;
                    if (scene !== this.currentScene && !this.transitioning) {
                        this._switchScene(scene);
                    }

                    // Init audio on first user interaction
                    if (!this.audio.initialized) {
                        this.audio.init();
                        this.audio.playScene(this.currentScene);
                    }
                });
            });

            // Sound toggle
            const soundBtn = document.getElementById('sound-btn');
            soundBtn.addEventListener('click', () => {
                if (!this.audio.initialized) {
                    this.audio.init();
                    this.audio.playScene(this.currentScene);
                }
                const muted = this.audio.toggleMute();
                soundBtn.classList.toggle('muted', muted);
            });

            // Fullscreen
            document.getElementById('fullscreen-btn').addEventListener('click', () => {
                if (!document.fullscreenElement) {
                    document.documentElement.requestFullscreen().catch(() => {});
                } else {
                    document.exitFullscreen();
                }
            });

            // UI auto-hide
            const showUI = () => {
                document.body.classList.add('ui-visible');
                clearTimeout(this.uiTimeout);
                this.uiTimeout = setTimeout(() => {
                    document.body.classList.remove('ui-visible');
                }, 3000);
            };

            document.addEventListener('mousemove', showUI);
            document.addEventListener('touchstart', showUI);
            showUI();

            // Resize
            const resize = () => this.renderer.resize();
            window.addEventListener('resize', resize);
            resize();
        }

        _switchScene(scene) {
            this.transitioning = true;
            const overlay = document.getElementById('transition-overlay');
            overlay.classList.add('active');

            // Init audio on scene switch if needed
            if (!this.audio.initialized) {
                this.audio.init();
            }

            setTimeout(() => {
                this.currentScene = scene;
                this.renderer.useProgram(scene);

                // Update button states
                document.querySelectorAll('.scene-btn').forEach(btn => {
                    btn.classList.toggle('active', btn.dataset.scene === scene);
                });

                this.audio.playScene(scene);

                setTimeout(() => {
                    overlay.classList.remove('active');
                    this.transitioning = false;
                }, 400);
            }, 800);
        }

        _hideLoading() {
            setTimeout(() => {
                document.getElementById('loading').classList.add('hidden');
            }, 800);
        }

        _startRender() {
            const loop = () => {
                this.renderer.resize();
                this.renderer.render();
                this.animFrameId = requestAnimationFrame(loop);
            };
            loop();
        }
    }

    // --- Start ---
    window.addEventListener('DOMContentLoaded', () => {
        try {
            new NatureApp();
        } catch (e) {
            document.getElementById('loading').innerHTML =
                '<div class="loading-content"><div class="loading-text" style="color:#f66;">' +
                'WebGL2 is required.<br>Please use a modern browser.' +
                '</div></div>';
            console.error(e);
        }
    });
})();
