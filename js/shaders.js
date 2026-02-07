// ============================================================
// Nature Simulation - GLSL Shaders
// ============================================================

const VERTEX_SHADER = `#version 300 es
in vec4 a_position;
void main() {
    gl_Position = a_position;
}
`;

// ============================================================
// Ocean Shader - Realistic ocean with sunset
// ============================================================
const OCEAN_SHADER = `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
out vec4 fragColor;

const float PI = 3.141592653589793;
const int TRACE_STEPS = 8;

// --- Noise ---
float hash(vec2 p) {
    float h = dot(p, vec2(127.1, 311.7));
    return fract(sin(h) * 43758.5453123);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
    );
}

// --- Sea Wave ---
float seaOctave(vec2 uv, float choppy) {
    uv += noise(uv);
    vec2 wv = 1.0 - abs(sin(uv));
    vec2 swv = abs(cos(uv));
    wv = mix(wv, swv, wv);
    return pow(1.0 - pow(wv.x * wv.y, 0.65), choppy);
}

float mapSea(vec3 p) {
    float freq = 0.16;
    float amp = 0.6;
    float choppy = 4.0;
    vec2 uv = p.xz;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);

    float h = 0.0;
    float t = u_time * 0.8;

    for (int i = 0; i < 5; i++) {
        float d = seaOctave((uv + t) * freq, choppy);
        d += seaOctave((uv - t) * freq, choppy);
        h += d * amp;
        uv *= m;
        freq *= 1.9;
        amp *= 0.22;
        choppy = mix(choppy, 1.0, 0.2);
    }
    return p.y - h;
}

vec3 seaNormal(vec3 p, float eps) {
    vec3 n;
    n.y = mapSea(p);
    n.x = mapSea(vec3(p.x + eps, p.y, p.z)) - n.y;
    n.z = mapSea(vec3(p.x, p.y, p.z + eps)) - n.y;
    n.y = eps;
    return normalize(n);
}

float traceSea(vec3 ori, vec3 dir, out vec3 p) {
    float tm = 0.0;
    float tx = 1000.0;
    float hx = mapSea(ori + dir * tx);
    if (hx > 0.0) { p = ori + dir * tx; return tx; }
    float hm = mapSea(ori + dir * tm);
    for (int i = 0; i < TRACE_STEPS; i++) {
        float tmid = mix(tm, tx, hm / (hm - hx));
        p = ori + dir * tmid;
        float hmid = mapSea(p);
        if (hmid < 0.0) { tx = tmid; hx = hmid; }
        else { tm = tmid; hm = hmid; }
    }
    return (tm + tx) * 0.5;
}

// --- Atmosphere ---
vec3 sunDir() {
    float angle = u_time * 0.02;
    return normalize(vec3(sin(angle) * 0.3, 0.35 + sin(u_time * 0.01) * 0.05, 0.8));
}

vec3 skyGradient(vec3 rd, vec3 sun) {
    float sunHeight = sun.y;
    float y = max(rd.y, 0.0);

    // Sunset/sunrise colors
    vec3 zenith = mix(vec3(0.15, 0.25, 0.6), vec3(0.2, 0.45, 0.8), sunHeight * 2.0);
    vec3 horizon = mix(vec3(0.9, 0.4, 0.15), vec3(0.65, 0.75, 0.85), sunHeight * 2.0);

    vec3 sky = mix(horizon, zenith, pow(y, 0.4));

    // Sun glow
    float sunDot = max(dot(rd, sun), 0.0);
    sky += vec3(1.0, 0.7, 0.3) * pow(sunDot, 8.0) * 0.5;
    sky += vec3(1.0, 0.9, 0.7) * pow(sunDot, 64.0) * 1.5;
    sky += vec3(1.0, 0.95, 0.9) * pow(sunDot, 512.0) * 3.0;

    return sky;
}

void main() {
    vec2 uv = (gl_FragCoord.xy * 2.0 - u_resolution.xy) / u_resolution.y;

    float t = u_time * 0.03;
    vec3 ro = vec3(sin(t * 0.7) * 2.0, 3.5, t * 8.0);
    vec3 ta = vec3(sin(t * 0.3) * 3.0, 1.8, ro.z + 25.0);

    vec3 cw = normalize(ta - ro);
    vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
    vec3 cv = cross(cu, cw);
    vec3 rd = normalize(uv.x * cu + uv.y * cv + 2.0 * cw);

    vec3 sun = sunDir();
    vec3 color = skyGradient(rd, sun);

    // Trace ocean
    vec3 p;
    float dist = traceSea(ro, rd, p);

    if (dist < 800.0) {
        vec3 n = seaNormal(p, 0.001 * dist);
        vec3 refl = reflect(rd, n);

        float fresnel = pow(clamp(1.0 - dot(n, -rd), 0.0, 1.0), 3.0) * 0.65;

        vec3 reflColor = skyGradient(refl, sun);

        // Sea color
        vec3 seaBase = vec3(0.0, 0.09, 0.18);
        vec3 seaWater = vec3(0.48, 0.54, 0.36);
        float atten = max(1.0 - dist * 0.0008, 0.0);
        vec3 seaColor = seaBase + seaWater * (p.y - 0.6) * 0.2 * atten;

        color = mix(seaColor, reflColor, fresnel);

        // Specular
        float spec = pow(max(dot(refl, sun), 0.0), 120.0);
        color += vec3(1.0, 0.9, 0.6) * spec * 0.7;

        // SSS approximation
        float sss = pow(max(dot(rd, sun), 0.0), 3.0) * max(n.y, 0.0) * 0.12;
        color += vec3(0.0, 0.25, 0.2) * sss;

        // Foam on wave peaks
        float foam = smoothstep(0.7, 1.2, p.y) * 0.3;
        color = mix(color, vec3(0.9, 0.95, 1.0), foam * atten);
    }

    // Horizon fog
    float fogAmount = 1.0 - exp(-dist * 0.00025);
    vec3 fogColor = skyGradient(rd, sun) * 0.85;
    color = mix(color, fogColor, clamp(fogAmount, 0.0, 1.0));

    // Tone mapping (ACES approximation)
    color = color * (2.51 * color + 0.03) / (color * (2.43 * color + 0.59) + 0.14);
    color = pow(clamp(color, 0.0, 1.0), vec3(0.85));

    fragColor = vec4(color, 1.0);
}
`;

// ============================================================
// Sky & Clouds Shader - Volumetric clouds
// ============================================================
const SKY_SHADER = `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
out vec4 fragColor;

// --- Noise ---
float hash(float n) { return fract(sin(n) * 43758.5453123); }

float noise3D(vec3 x) {
    vec3 p = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);

    float n = p.x + p.y * 57.0 + p.z * 113.0;
    return mix(
        mix(mix(hash(n), hash(n + 1.0), f.x),
            mix(hash(n + 57.0), hash(n + 58.0), f.x), f.y),
        mix(mix(hash(n + 113.0), hash(n + 114.0), f.x),
            mix(hash(n + 170.0), hash(n + 171.0), f.x), f.y),
        f.z
    );
}

float fbm(vec3 p) {
    float f = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 5; i++) {
        f += amp * noise3D(p);
        p *= 2.02;
        amp *= 0.5;
    }
    return f;
}

// --- Cloud density ---
float cloudDensity(vec3 p) {
    float wind = u_time * 0.015;
    vec3 q = p + vec3(wind, 0.0, wind * 0.5);

    float base = fbm(q * 0.3);
    float detail = fbm(q * 1.2 + vec3(3.1, 1.4, 2.7));

    float density = base - 0.42;
    density -= detail * 0.15;
    density = max(density, 0.0) * 2.5;

    // Shape: flatten at edges of cloud layer
    float h = (p.y - 800.0) / 400.0;
    density *= smoothstep(0.0, 0.2, h) * smoothstep(1.0, 0.7, h);

    return density;
}

// --- Sky atmosphere ---
vec3 atmosphere(vec3 rd, vec3 sun) {
    float y = max(rd.y, 0.0);

    // Rayleigh-like scattering
    vec3 blue = vec3(0.3, 0.55, 0.85);
    vec3 horizon = vec3(0.75, 0.82, 0.92);

    float sunAngle = sun.y;
    if (sunAngle < 0.3) {
        float t = sunAngle / 0.3;
        horizon = mix(vec3(0.9, 0.5, 0.25), horizon, t);
        blue = mix(vec3(0.4, 0.4, 0.7), blue, t);
    }

    vec3 sky = mix(horizon, blue, pow(y, 0.35));

    // Sun disc and glow
    float sunDot = max(dot(rd, sun), 0.0);
    sky += vec3(1.0, 0.95, 0.8) * pow(sunDot, 256.0) * 3.0;
    sky += vec3(1.0, 0.8, 0.5) * pow(sunDot, 16.0) * 0.3;

    return sky;
}

void main() {
    vec2 uv = (gl_FragCoord.xy * 2.0 - u_resolution.xy) / u_resolution.y;

    // Camera - looking upward at sky
    float t = u_time * 0.01;
    vec3 ro = vec3(t * 20.0, 500.0, t * 10.0);

    // Look direction: mostly up with slight wander
    vec3 forward = normalize(vec3(sin(t * 0.5) * 0.1, 0.9, cos(t * 0.3) * 0.1));
    vec3 right = normalize(cross(forward, vec3(0.0, 0.0, 1.0)));
    vec3 up = cross(right, forward);
    vec3 rd = normalize(uv.x * right + uv.y * up + 1.8 * forward);

    vec3 sun = normalize(vec3(0.4, 0.45, 0.6));
    vec3 color = atmosphere(rd, sun);

    // --- Raymarch clouds ---
    if (rd.y > 0.01) {
        float cloudMin = 800.0;
        float cloudMax = 1200.0;

        float tMin = (cloudMin - ro.y) / rd.y;
        float tMax = (cloudMax - ro.y) / rd.y;

        if (tMin > 0.0) {
            int steps = 32;
            float dt = (tMax - tMin) / float(steps);

            vec4 sum = vec4(0.0);
            vec3 lightDir = sun;

            for (int i = 0; i < 32; i++) {
                if (sum.a > 0.98) break;

                float tc = tMin + dt * (float(i) + 0.5);
                vec3 pos = ro + rd * tc;

                float d = cloudDensity(pos);

                if (d > 0.01) {
                    // Light sampling
                    float lightD = cloudDensity(pos + lightDir * 40.0);
                    float shadow = exp(-lightD * 1.5);

                    // Cloud color with silver lining
                    vec3 cloudCol = mix(vec3(0.35, 0.37, 0.45), vec3(1.0, 0.98, 0.95), shadow);

                    // Ambient from sky
                    cloudCol += vec3(0.15, 0.2, 0.3) * 0.3;

                    // Sun-facing glow
                    float phase = pow(max(dot(rd, lightDir), 0.0), 8.0);
                    cloudCol += vec3(1.0, 0.9, 0.7) * phase * shadow * 0.5;

                    float alpha = d * dt * 0.8;
                    sum += vec4(cloudCol * alpha, alpha) * (1.0 - sum.a);
                }
            }

            color = mix(color, sum.rgb / max(sum.a, 0.001), sum.a);
        }
    }

    // Tone mapping
    color = color * (2.51 * color + 0.03) / (color * (2.43 * color + 0.59) + 0.14);
    color = pow(clamp(color, 0.0, 1.0), vec3(0.9));

    fragColor = vec4(color, 1.0);
}
`;

// ============================================================
// River Shader - Mountain stream with flowing water
// ============================================================
const RIVER_SHADER = `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
out vec4 fragColor;

// --- Noise ---
float hash(vec2 p) {
    float h = dot(p, vec2(127.1, 311.7));
    return fract(sin(h) * 43758.5453);
}

float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(41.1, 289.7))) * 45758.5453);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
    );
}

float fbm(vec2 p) {
    float f = 0.0, amp = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 5; i++) {
        f += amp * noise(p);
        p = m * p;
        amp *= 0.5;
    }
    return f;
}

// --- Voronoi for rocks ---
float voronoi(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float minDist = 1.0;
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 neighbor = vec2(float(x), float(y));
            vec2 point = vec2(hash21(i + neighbor), hash(i + neighbor));
            vec2 diff = neighbor + point - f;
            minDist = min(minDist, dot(diff, diff));
        }
    }
    return sqrt(minDist);
}

// --- Terrain ---
float terrain(vec2 p) {
    float h = fbm(p * 0.15) * 3.0;

    // River channel
    float riverX = sin(p.y * 0.08) * 3.0 + sin(p.y * 0.03) * 5.0;
    float riverDist = abs(p.x - riverX);
    float riverWidth = 3.5 + sin(p.y * 0.1) * 0.8;
    float river = smoothstep(0.0, riverWidth, riverDist);

    h *= river;
    h -= (1.0 - river) * 0.8;
    return h;
}

vec3 terrainNormal(vec2 p, float eps) {
    float h = terrain(p);
    float hx = terrain(p + vec2(eps, 0.0));
    float hz = terrain(p + vec2(0.0, eps));
    return normalize(vec3(h - hx, eps, h - hz));
}

// --- Water ---
float waterHeight(vec2 p) {
    float flow = u_time * 1.5;
    vec2 q = p;
    q.y -= flow;
    float w = noise(q * 2.0) * 0.04;
    w += noise(q * 4.0 + vec2(flow * 0.3, 0.0)) * 0.02;
    w += noise(q * 8.0 - vec2(0.0, flow * 0.5)) * 0.01;
    return w;
}

vec3 waterNormal(vec2 p) {
    float eps = 0.05;
    float h = waterHeight(p);
    float hx = waterHeight(p + vec2(eps, 0.0));
    float hz = waterHeight(p + vec2(0.0, eps));
    return normalize(vec3(h - hx, eps * 2.0, h - hz));
}

// --- Caustics ---
float caustics(vec2 p) {
    float flow = u_time * 0.8;
    float v1 = voronoi(p * 1.5 + vec2(0.0, -flow));
    float v2 = voronoi(p * 1.5 + vec2(flow * 0.3, -flow * 0.7) + 3.7);
    return pow(min(v1, v2), 2.0) * 3.0;
}

void main() {
    vec2 uv = (gl_FragCoord.xy * 2.0 - u_resolution.xy) / u_resolution.y;

    // Camera looking down at river
    float t = u_time * 0.02;
    vec3 ro = vec3(sin(t) * 0.5, 5.0, t * 8.0);
    vec3 ta = vec3(sin(t * 0.5) * 1.0, 0.0, ro.z + 8.0);

    vec3 cw = normalize(ta - ro);
    vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
    vec3 cv = cross(cu, cw);
    vec3 rd = normalize(uv.x * cu + uv.y * cv + 1.5 * cw);

    vec3 sun = normalize(vec3(0.5, 0.8, 0.3));

    // Sky
    float skyT = max(rd.y, 0.0);
    vec3 skyColor = mix(vec3(0.5, 0.7, 0.4), vec3(0.3, 0.55, 0.85), pow(skyT, 0.3));
    float sunDot = max(dot(rd, sun), 0.0);
    skyColor += vec3(1.0, 0.9, 0.7) * pow(sunDot, 64.0) * 0.8;

    vec3 color = skyColor;

    // Ray-plane intersection for ground/water
    if (rd.y < 0.0) {
        // Ground plane at y=0
        float tGround = -ro.y / rd.y;
        vec3 groundPos = ro + rd * tGround;

        float h = terrain(groundPos.xz);
        float riverX = sin(groundPos.z * 0.08) * 3.0 + sin(groundPos.z * 0.03) * 5.0;
        float riverDist = abs(groundPos.x - riverX);
        float riverWidth = 3.5 + sin(groundPos.z * 0.1) * 0.8;
        float isRiver = 1.0 - smoothstep(0.0, riverWidth, riverDist);

        if (isRiver > 0.1) {
            // --- Water surface ---
            vec3 wn = waterNormal(groundPos.xz);
            vec3 refl = reflect(rd, wn);

            // Reflection color
            vec3 reflColor = mix(vec3(0.4, 0.6, 0.3), vec3(0.3, 0.5, 0.8), max(refl.y, 0.0));
            reflColor += vec3(1.0, 0.9, 0.7) * pow(max(dot(refl, sun), 0.0), 64.0) * 0.5;

            // Riverbed - pebbles and caustics
            float pebbles = voronoi(groundPos.xz * 2.0) * 0.5 + 0.3;
            vec3 bedColor = mix(vec3(0.25, 0.2, 0.15), vec3(0.4, 0.35, 0.25), pebbles);
            float caust = caustics(groundPos.xz);
            bedColor += vec3(0.15, 0.2, 0.1) * caust;

            // Water color with depth
            float depth = 0.8;
            vec3 waterCol = mix(bedColor, vec3(0.05, 0.2, 0.15), depth * 0.5);

            // Fresnel
            float fresnel = pow(1.0 - max(dot(wn, -rd), 0.0), 4.0) * 0.6;
            color = mix(waterCol, reflColor, fresnel);

            // Specular
            float spec = pow(max(dot(refl, sun), 0.0), 80.0);
            color += vec3(1.0, 0.95, 0.8) * spec * 0.4;

            // Foam at edges
            float foam = smoothstep(riverWidth * 0.9, riverWidth, riverDist);
            foam += smoothstep(0.3, 0.0, riverDist) * 0.3;
            float foamPattern = noise(groundPos.xz * 8.0 - vec2(0.0, u_time * 2.0));
            color = mix(color, vec3(0.85, 0.9, 0.85), foam * foamPattern * isRiver);

        } else {
            // --- Ground/banks ---
            vec3 n = terrainNormal(groundPos.xz, 0.1);
            float diff = max(dot(n, sun), 0.0) * 0.7 + 0.3;

            // Ground color - green with variation
            float grassNoise = fbm(groundPos.xz * 0.5);
            vec3 groundColor = mix(vec3(0.15, 0.35, 0.08), vec3(0.25, 0.5, 0.1), grassNoise);

            // Rocks near river
            float rockZone = smoothstep(riverWidth + 2.0, riverWidth, riverDist);
            vec3 rockColor = vec3(0.35, 0.32, 0.28) * (voronoi(groundPos.xz * 1.5) * 0.5 + 0.5);
            groundColor = mix(groundColor, rockColor, rockZone * 0.7);

            color = groundColor * diff;

            // Trees in distance (simple)
            float treeLine = fbm(groundPos.xz * 0.08);
            if (riverDist > riverWidth + 3.0 && treeLine > 0.45) {
                color = mix(color, vec3(0.08, 0.2, 0.05), 0.5);
            }
        }

        // Distance fog
        float fogAmount = 1.0 - exp(-tGround * 0.015);
        vec3 fogColor = vec3(0.5, 0.6, 0.5) * 0.8;
        color = mix(color, fogColor, clamp(fogAmount, 0.0, 1.0));
    }

    // Tone mapping
    color = color * (2.51 * color + 0.03) / (color * (2.43 * color + 0.59) + 0.14);
    color = pow(clamp(color, 0.0, 1.0), vec3(0.85));

    fragColor = vec4(color, 1.0);
}
`;

// ============================================================
// Starry Night Shader - Night sky with stars and milky way
// ============================================================
const STARNIGHT_SHADER = `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
out vec4 fragColor;

const float PI = 3.141592653589793;

// --- Hash ---
float hash(vec2 p) {
    float h = dot(p, vec2(127.1, 311.7));
    return fract(sin(h) * 43758.5453123);
}

float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(41.1, 289.7))) * 45758.5453);
}

vec2 hash22(vec2 p) {
    return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
    );
}

float fbm(vec2 p) {
    float f = 0.0, amp = 0.5;
    for (int i = 0; i < 6; i++) {
        f += amp * noise(p);
        p *= 2.03;
        amp *= 0.5;
    }
    return f;
}

// --- Stars ---
float stars(vec2 uv, float scale, float brightness) {
    vec2 id = floor(uv * scale);
    vec2 gv = fract(uv * scale) - 0.5;

    float star = 0.0;
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 offset = vec2(float(x), float(y));
            vec2 cellId = id + offset;
            vec2 randPos = hash22(cellId) - 0.5;
            vec2 diff = gv - offset - randPos;
            float dist = length(diff);

            float h = hash(cellId);
            if (h > 0.7) {
                float size = (h - 0.7) * 3.33;
                // Twinkling
                float twinkle = sin(u_time * (1.0 + h * 3.0) + h * 100.0) * 0.5 + 0.5;
                twinkle = mix(0.5, 1.0, twinkle);

                float s = brightness * size * twinkle / (dist * 60.0 + 0.01);
                s = smoothstep(0.0, 1.0, s);
                star += s;
            }
        }
    }
    return star;
}

// --- Milky Way ---
float milkyWay(vec2 uv) {
    // Diagonal band across sky
    float angle = 0.6;
    vec2 rotUV = vec2(
        uv.x * cos(angle) - uv.y * sin(angle),
        uv.x * sin(angle) + uv.y * cos(angle)
    );

    float band = exp(-rotUV.x * rotUV.x * 2.0);
    float detail = fbm(rotUV * 3.0 + vec2(0.0, u_time * 0.005));
    float stars = fbm(rotUV * 8.0);

    return band * (detail * 0.8 + stars * 0.4) * 0.6;
}

// --- Shooting star ---
float shootingStar(vec2 uv) {
    float result = 0.0;

    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float period = 8.0 + fi * 5.0;
        float phase = fi * 17.3;
        float t = mod(u_time + phase, period);

        if (t < 1.0) {
            float progress = t;
            vec2 startPos = vec2(
                hash(vec2(fi, floor((u_time + phase) / period))) * 2.0 - 1.0,
                hash(vec2(fi + 10.0, floor((u_time + phase) / period))) * 0.8 + 0.2
            );

            vec2 dir = normalize(vec2(0.6 + hash(vec2(fi, 3.0)) * 0.4, -0.3 - hash(vec2(fi, 7.0)) * 0.3));
            vec2 currentPos = startPos + dir * progress * 0.8;

            // Trail
            for (float s = 0.0; s < 1.0; s += 0.05) {
                vec2 trailPos = startPos + dir * progress * 0.8 * s;
                float dist = length(uv - trailPos);
                float brightness = (1.0 - s) * smoothstep(1.0, 0.3, t);
                result += brightness * 0.003 / (dist + 0.001);
            }
        }
    }

    return min(result, 2.0);
}

// --- Aurora ---
float aurora(vec2 uv) {
    float a = 0.0;
    float y = uv.y - 0.2;

    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float wave = sin(uv.x * (2.0 + fi) + u_time * (0.1 + fi * 0.05) + fi * 2.0) * 0.1;
        wave += sin(uv.x * (5.0 + fi * 2.0) - u_time * 0.08 + fi) * 0.05;

        float band = exp(-(y - wave - fi * 0.12) * (y - wave - fi * 0.12) * 30.0);
        a += band * (0.5 + fi * 0.2);
    }

    return a * 0.4;
}

// --- Moon ---
float moon(vec2 uv, vec2 pos, float size) {
    float dist = length(uv - pos);
    float m = smoothstep(size, size - 0.005, dist);

    // Craters
    float crater = 0.0;
    vec2 moonUV = (uv - pos) / size;
    crater += smoothstep(0.2, 0.15, length(moonUV - vec2(0.2, 0.1))) * 0.15;
    crater += smoothstep(0.15, 0.1, length(moonUV - vec2(-0.15, 0.25))) * 0.1;
    crater += smoothstep(0.1, 0.06, length(moonUV - vec2(0.1, -0.2))) * 0.08;

    return m * (1.0 - crater);
}

void main() {
    vec2 uv = (gl_FragCoord.xy * 2.0 - u_resolution.xy) / u_resolution.y;

    // Slow camera rotation
    float t = u_time * 0.008;
    float ca = t * 0.3;
    vec2 ruv = vec2(
        uv.x * cos(ca) - uv.y * sin(ca),
        uv.x * sin(ca) + uv.y * cos(ca)
    );

    // Night sky gradient
    float y = uv.y * 0.5 + 0.5;
    vec3 skyDark = vec3(0.01, 0.01, 0.03);
    vec3 skyHorizon = vec3(0.04, 0.04, 0.12);
    vec3 color = mix(skyHorizon, skyDark, pow(y, 0.6));

    // Nebula colors
    float nebula = fbm(ruv * 1.5 + vec2(t * 0.5, 0.0));
    color += vec3(0.08, 0.02, 0.12) * nebula * 0.5;
    color += vec3(0.02, 0.04, 0.1) * fbm(ruv * 2.0 + 5.0) * 0.3;

    // Milky Way
    float mw = milkyWay(ruv);
    color += vec3(0.6, 0.6, 0.8) * mw;

    // Stars - multiple layers at different scales
    float s = 0.0;
    s += stars(ruv, 15.0, 1.0);
    s += stars(ruv + 100.0, 30.0, 0.7);
    s += stars(ruv + 200.0, 60.0, 0.4);
    s += stars(ruv + 300.0, 100.0, 0.2);

    // Star color variation
    vec3 starColor = mix(vec3(0.8, 0.85, 1.0), vec3(1.0, 0.9, 0.7),
                         hash(floor(ruv * 30.0)) * 0.5);
    color += starColor * s;

    // Moon
    vec2 moonPos = vec2(0.6, 0.5);
    float m = moon(uv, moonPos, 0.08);
    color += vec3(0.95, 0.93, 0.85) * m * 0.9;

    // Moon glow
    float moonGlow = 0.02 / (length(uv - moonPos) + 0.05);
    color += vec3(0.2, 0.2, 0.3) * moonGlow * 0.3;

    // Shooting stars
    float shoot = shootingStar(ruv);
    color += vec3(0.8, 0.85, 1.0) * shoot;

    // Aurora
    float aur = aurora(uv);
    vec3 auroraColor = mix(vec3(0.1, 0.8, 0.3), vec3(0.2, 0.3, 0.9), uv.y * 2.0);
    color += auroraColor * aur;

    // Subtle vignette
    float vignette = 1.0 - dot(uv * 0.5, uv * 0.5) * 0.3;
    color *= vignette;

    // Gamma
    color = pow(clamp(color, 0.0, 1.0), vec3(0.9));

    fragColor = vec4(color, 1.0);
}
`;
