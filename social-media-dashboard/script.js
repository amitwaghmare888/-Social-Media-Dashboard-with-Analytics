(function () {
    'use strict';

    const CONFIG = {
        API_BASE_URL: 'https://api.example.com/v1',
        WS_URL: 'wss://ws.example.com',
        CACHE_DURATION: 5 * 60 * 1000,
        RETRY_ATTEMPTS: 3,
        RETRY_DELAY: 1000,
        AUTO_REFRESH_INTERVAL: 30000,
        STORAGE_KEYS: {
            AUTH_TOKEN: 'smd_auth_token',
            REFRESH_TOKEN: 'smd_refresh_token',
            USER_DATA: 'smd_user_data',
            SETTINGS: 'smd_settings',
            CACHE: 'smd_cache',
            THEME: 'smd_theme'
        }
    };

    const Logger = {
        levels: { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 },
        currentLevel: 1,

        log(level, ...args) {
            if (level >= this.currentLevel) {
                const timestamp = new Date().toISOString();
                const prefix = `[${timestamp}] [${level.toString().toUpperCase()}]`;
                console[level === 3 ? 'error' : level === 2 ? 'warn' : 'log'](prefix, ...args);
            }
        },

        debug(...args) { this.log(this.levels.DEBUG, ...args); },
        info(...args) { this.log(this.levels.INFO, ...args); },
        warn(...args) { this.log(this.levels.WARN, ...args); },
        error(...args) { this.log(this.levels.ERROR, ...args); }
    };

    const Storage = {
        get(key) {
            try {
                const item = localStorage.getItem(key);
                return item ? JSON.parse(item) : null;
            } catch (e) {
                Logger.error('Storage.get error:', e);
                return null;
            }
        },

        set(key, value) {
            try {
                localStorage.setItem(key, JSON.stringify(value));
                return true;
            } catch (e) {
                Logger.error('Storage.set error:', e);
                return false;
            }
        },

        remove(key) {
            try {
                localStorage.removeItem(key);
                return true;
            } catch (e) {
                Logger.error('Storage.remove error:', e);
                return false;
            }
        },

        clear() {
            try {
                Object.values(CONFIG.STORAGE_KEYS).forEach(key => localStorage.removeItem(key));
                return true;
            } catch (e) {
                Logger.error('Storage.clear error:', e);
                return false;
            }
        }
    };

    const Validator = {
        sanitize(str) {
            if (typeof str !== 'string') return '';
            return str.replace(/[<>\"'&]/g, '').trim();
        },

        sanitizeObject(obj) {
            const sanitized = {};
            for (const [key, value] of Object.entries(obj)) {
                sanitized[key] = typeof value === 'string' ? this.sanitize(value) : value;
            }
            return sanitized;
        },

        validateEmail(email) {
            return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
        },

        validateRequired(value) {
            return value !== null && value !== undefined && value !== '';
        },

        validateRange(value, min, max) {
            return typeof value === 'number' && value >= min && value <= max;
        }
    };

    class CacheManager {
        constructor() {
            this.cache = new Map();
            this.loadFromStorage();
        }

        loadFromStorage() {
            const cached = Storage.get(CONFIG.STORAGE_KEYS.CACHE);
            if (cached) {
                this.cache = new Map(cached);
                this.cleanup();
            }
        }

        saveToStorage() {
            Storage.set(CONFIG.STORAGE_KEYS.CACHE, Array.from(this.cache.entries()));
        }

        get(key) {
            const entry = this.cache.get(key);
            if (!entry) return null;

            if (Date.now() - entry.timestamp > CONFIG.CACHE_DURATION) {
                this.cache.delete(key);
                this.saveToStorage();
                return null;
            }

            Logger.debug('Cache hit:', key);
            return entry.data;
        }

        set(key, data) {
            this.cache.set(key, { data, timestamp: Date.now() });
            this.saveToStorage();
        }

        delete(key) {
            this.cache.delete(key);
            this.saveToStorage();
        }

        clear() {
            this.cache.clear();
            this.saveToStorage();
        }

        cleanup() {
            const now = Date.now();
            for (const [key, entry] of this.cache.entries()) {
                if (now - entry.timestamp > CONFIG.CACHE_DURATION) {
                    this.cache.delete(key);
                }
            }
        }
    }

    const cache = new CacheManager();

    class AuthManager {
        constructor() {
            this.token = Storage.get(CONFIG.STORAGE_KEYS.AUTH_TOKEN);
            this.refreshToken = Storage.get(CONFIG.STORAGE_KEYS.REFRESH_TOKEN);
            this.userData = Storage.get(CONFIG.STORAGE_KEYS.USER_DATA);
        }

        isAuthenticated() {
            return !!this.token;
        }

        async login(credentials) {
            try {
                Logger.info('Attempting login...');
                const response = await API.post('/auth/login', credentials);

                if (response.success) {
                    this.setSession(response.data);
                    Logger.info('Login successful');
                    return { success: true, user: response.data.user };
                }

                return { success: false, error: response.error };
            } catch (error) {
                Logger.error('Login failed:', error);
                return { success: false, error: error.message };
            }
        }

        async logout() {
            try {
                await API.post('/auth/logout', { token: this.token });
            } catch (e) {
                Logger.warn('Logout API call failed, clearing locally');
            }

            this.clearSession();
            Logger.info('Logged out');
        }

        setSession(data) {
            this.token = data.token;
            this.refreshToken = data.refreshToken;
            this.userData = data.user;

            Storage.set(CONFIG.STORAGE_KEYS.AUTH_TOKEN, data.token);
            Storage.set(CONFIG.STORAGE_KEYS.REFRESH_TOKEN, data.refreshToken);
            Storage.set(CONFIG.STORAGE_KEYS.USER_DATA, data.user);
        }

        clearSession() {
            this.token = null;
            this.refreshToken = null;
            this.userData = null;

            Storage.remove(CONFIG.STORAGE_KEYS.AUTH_TOKEN);
            Storage.remove(CONFIG.STORAGE_KEYS.REFRESH_TOKEN);
            Storage.remove(CONFIG.STORAGE_KEYS.USER_DATA);
        }

        async refreshToken() {
            if (!this.refreshToken) return false;

            try {
                const response = await API.post('/auth/refresh', { refreshToken: this.refreshToken });
                if (response.success) {
                    this.setSession(response.data);
                    return true;
                }
            } catch (e) {
                Logger.error('Token refresh failed:', e);
            }

            this.clearSession();
            return false;
        }

        getToken() {
            return this.token;
        }

        getUser() {
            return this.userData;
        }
    }

    const auth = new AuthManager();

    class API {
        static async request(endpoint, options = {}) {
            const cacheKey = `${options.method || 'GET'}_${endpoint}_${JSON.stringify(options.body || {})}`;

            if (options.method === 'GET' && !options.noCache) {
                const cached = cache.get(cacheKey);
                if (cached) return cached;
            }

            let attempts = 0;

            while (attempts < CONFIG.RETRY_ATTEMPTS) {
                try {
                    const response = await this.execute(endpoint, options, cacheKey);
                    return response;
                } catch (error) {
                    attempts++;
                    Logger.warn(`Request failed (attempt ${attempts}/${CONFIG.RETRY_ATTEMPTS}):`, error.message);

                    if (attempts >= CONFIG.RETRY_ATTEMPTS) {
                        throw error;
                    }

                    await this.delay(CONFIG.RETRY_DELAY * attempts);
                }
            }
        }

        static async execute(endpoint, options, cacheKey) {
            const url = `${CONFIG.API_BASE_URL}${endpoint}`;
            const headers = {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            };

            if (auth.isAuthenticated()) {
                headers['Authorization'] = `Bearer ${auth.getToken()}`;
            }

            const config = {
                ...options,
                headers: { ...headers, ...options.headers }
            };

            Logger.debug('API Request:', options.method || 'GET', endpoint);

            const response = await fetch(url, config);

            if (response.status === 401) {
                const refreshed = await auth.refreshToken();
                if (refreshed) {
                    headers['Authorization'] = `Bearer ${auth.getToken()}`;
                    const retryResponse = await fetch(url, config);
                    return this.handleResponse(retryResponse, cacheKey);
                }
                auth.clearSession();
                throw new Error('Unauthorized');
            }

            return this.handleResponse(response, cacheKey);
        }

        static async handleResponse(response, cacheKey) {
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || `HTTP ${response.status}`);
            }

            if (cacheKey && response.url.includes('/GET')) {
                cache.set(cacheKey, data);
            }

            return data;
        }

        static delay(ms) {
            return new Promise(resolve => setTimeout(resolve, ms));
        }

        static async get(endpoint, options = {}) {
            return this.request(endpoint, { ...options, method: 'GET' });
        }

        static async post(endpoint, body, options = {}) {
            return this.request(endpoint, {
                ...options,
                method: 'POST',
                body: JSON.stringify(Validator.sanitizeObject(body))
            });
        }

        static async put(endpoint, body, options = {}) {
            return this.request(endpoint, {
                ...options,
                method: 'PUT',
                body: JSON.stringify(Validator.sanitizeObject(body))
            });
        }

        static async delete(endpoint, options = {}) {
            return this.request(endpoint, { ...options, method: 'DELETE' });
        }
    }

    class WebSocketManager {
        constructor() {
            this.ws = null;
            this.reconnectAttempts = 0;
            this.maxReconnectAttempts = 5;
            this.reconnectDelay = 1000;
            this.listeners = new Map();
            this.messageQueue = [];
        }

        connect() {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                return;
            }

            try {
                this.ws = new WebSocket(CONFIG.WS_URL);

                this.ws.onopen = () => {
                    Logger.info('WebSocket connected');
                    this.reconnectAttempts = 0;
                    this.authenticate();
                    this.flushQueue();
                    this.emit('connected');
                };

                this.ws.onmessage = (event) => {
                    this.handleMessage(event.data);
                };

                this.ws.onclose = () => {
                    Logger.warn('WebSocket disconnected');
                    this.emit('disconnected');
                    this.reconnect();
                };

                this.ws.onerror = (error) => {
                    Logger.error('WebSocket error:', error);
                    this.emit('error', error);
                };
            } catch (error) {
                Logger.error('WebSocket connection failed:', error);
                this.reconnect();
            }
        }

        authenticate() {
            if (auth.isAuthenticated()) {
                this.send({ type: 'auth', token: auth.getToken() });
            }
        }

        reconnect() {
            if (this.reconnectAttempts >= this.maxReconnectAttempts) {
                Logger.error('Max reconnection attempts reached');
                return;
            }

            this.reconnectAttempts++;
            const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);

            Logger.info(`Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`);
            setTimeout(() => this.connect(), delay);
        }

        handleMessage(data) {
            try {
                const message = JSON.parse(data);
                Logger.debug('WebSocket message:', message);

                switch (message.type) {
                    case 'metric_update':
                        this.emit('metrics', message.data);
                        break;
                    case 'notification':
                        this.emit('notification', message.data);
                        break;
                    case 'alert':
                        this.emit('alert', message.data);
                        break;
                    default:
                        this.emit('message', message);
                }
            } catch (e) {
                Logger.error('Failed to parse WebSocket message:', e);
            }
        }

        send(data) {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                this.ws.send(JSON.stringify(data));
            } else {
                this.messageQueue.push(data);
            }
        }

        flushQueue() {
            while (this.messageQueue.length > 0) {
                const message = this.messageQueue.shift();
                this.send(message);
            }
        }

        on(event, callback) {
            if (!this.listeners.has(event)) {
                this.listeners.set(event, []);
            }
            this.listeners.get(event).push(callback);
        }

        off(event, callback) {
            if (!this.listeners.has(event)) return;
            const callbacks = this.listeners.get(event);
            const index = callbacks.indexOf(callback);
            if (index > -1) {
                callbacks.splice(index, 1);
            }
        }

        emit(event, data) {
            if (!this.listeners.has(event)) return;
            this.listeners.get(event).forEach(callback => callback(data));
        }

        disconnect() {
            if (this.ws) {
                this.ws.close();
                this.ws = null;
            }
        }
    }

    const wsManager = new WebSocketManager();

    const StateManager = {
        state: {
            currentSection: 'dashboard',
            metrics: null,
            charts: {},
            posts: [],
            notifications: [],
            settings: {
                theme: 'dark',
                refreshInterval: 30000,
                dataRetention: 30
            },
            isLoading: false,
            error: null,
            lastUpdated: null
        },

        listeners: new Map(),

        getState() {
            return { ...this.state };
        },

        setState(updates) {
            const prevState = { ...this.state };
            this.state = { ...this.state, ...updates };
            this.notify(prevState);
        },

        subscribe(key, callback) {
            if (!this.listeners.has(key)) {
                this.listeners.set(key, []);
            }
            this.listeners.get(key).push(callback);
            return () => {
                const callbacks = this.listeners.get(key);
                const index = callbacks.indexOf(callback);
                if (index > -1) callbacks.splice(index, 1);
            };
        },

        notify(prevState) {
            for (const [key, callbacks] of this.listeners.entries()) {
                if (prevState[key] !== this.state[key]) {
                    callbacks.forEach(cb => cb(this.state[key], prevState[key]));
                }
            }
        },

        reset() {
            this.state = {
                currentSection: 'dashboard',
                metrics: null,
                charts: {},
                posts: [],
                notifications: [],
                settings: this.state.settings,
                isLoading: false,
                error: null,
                lastUpdated: null
            };
        }
    };

    function getSampleData() {
        return {
            engagementTrends: {
                labels: ['Jan 1', 'Jan 5', 'Jan 10', 'Jan 15', 'Jan 20', 'Jan 25', 'Jan 30'],
                likes: [4200, 4800, 5100, 4600, 5800, 6200, 7100],
                comments: [1200, 1400, 1100, 1600, 1800, 2100, 2400],
                shares: [800, 950, 780, 1200, 1400, 1600, 1900]
            },
            followerGrowth: {
                labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4'],
                data: [12500, 15800, 19200, 24850]
            },
            demographics: {
                labels: ['18-24', '25-34', '35-44', '45-54', '55+'],
                data: [22, 38, 24, 11, 5]
            },
            postPerformance: {
                labels: ['Video', 'Image', 'Carousel', 'Story', 'Reel'],
                data: [85, 72, 68, 58, 92]
            },
            contentDistribution: {
                labels: ['Video', 'Image', 'Text', 'Link'],
                data: [35, 40, 15, 10]
            }
        };
    }

    function getSamplePosts() {
        return [
            {
                id: 1,
                text: 'Excited to announce our new product launch! 🚀 #innovation #tech',
                platform: 'instagram',
                reach: '45.2K',
                engagement: 92,
                date: 'Jan 28, 2026'
            },
            {
                id: 2,
                text: 'Check out our latest case study on social media trends',
                platform: 'linkedin',
                reach: '28.7K',
                engagement: 78,
                date: 'Jan 27, 2026'
            },
            {
                id: 3,
                text: 'Monday motivation: Success is not final, failure is not fatal',
                platform: 'twitter',
                reach: '12.4K',
                engagement: 65,
                date: 'Jan 27, 2026'
            },
            {
                id: 4,
                text: 'Behind the scenes of our photoshoot 📸',
                platform: 'facebook',
                reach: '67.8K',
                engagement: 88,
                date: 'Jan 26, 2026'
            },
            {
                id: 5,
                text: 'New blog post: 10 tips for better content strategy',
                platform: 'linkedin',
                reach: '19.3K',
                engagement: 71,
                date: 'Jan 25, 2026'
            }
        ];
    }

    const ChartDefaults = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { display: false }
        },
        scales: {
            x: {
                grid: { color: 'rgba(255, 255, 255, 0.05)', drawBorder: false },
                ticks: { color: 'rgba(255, 255, 255, 0.5)', font: { family: 'Inter', size: 11 } }
            },
            y: {
                grid: { color: 'rgba(255, 255, 255, 0.05)', drawBorder: false },
                ticks: { color: 'rgba(255, 255, 255, 0.5)', font: { family: 'Inter', size: 11 } }
            }
        }
    };

    const ChartManager = {
        charts: {},

        createFollowersChart() {
            const ctx = document.getElementById('followersChart');
            if (!ctx) return;
            this.charts.followers = new Chart(ctx.getContext('2d'), {
                type: 'line',
                data: {
                    labels: ['', '', '', '', '', '', ''],
                    datasets: [{
                        data: [32, 38, 35, 42, 48, 52, 58],
                        borderColor: '#4facfe',
                        borderWidth: 2,
                        fill: true,
                        backgroundColor: 'rgba(79, 172, 254, 0.1)',
                        tension: 0.4,
                        pointRadius: 0
                    }]
                },
                options: { ...ChartDefaults, scales: { x: { display: false }, y: { display: false } } }
            });
        },

        createEngagementChart() {
            const ctx = document.getElementById('engagementChart');
            if (!ctx) return;
            this.charts.engagement = new Chart(ctx.getContext('2d'), {
                type: 'line',
                data: {
                    labels: ['', '', '', '', '', '', ''],
                    datasets: [{
                        data: [45, 52, 48, 58, 62, 55, 68],
                        borderColor: '#ec4899',
                        borderWidth: 2,
                        fill: true,
                        backgroundColor: 'rgba(236, 72, 153, 0.1)',
                        tension: 0.4,
                        pointRadius: 0
                    }]
                },
                options: { ...ChartDefaults, scales: { x: { display: false }, y: { display: false } } }
            });
        },

        createPostsChart() {
            const ctx = document.getElementById('postsChart');
            if (!ctx) return;
            this.charts.posts = new Chart(ctx.getContext('2d'), {
                type: 'line',
                data: {
                    labels: ['', '', '', '', '', '', ''],
                    datasets: [{
                        data: [12, 18, 15, 22, 28, 24, 32],
                        borderColor: '#a855f7',
                        borderWidth: 2,
                        fill: true,
                        backgroundColor: 'rgba(168, 85, 247, 0.1)',
                        tension: 0.4,
                        pointRadius: 0
                    }]
                },
                options: { ...ChartDefaults, scales: { x: { display: false }, y: { display: false } } }
            });
        },

        createReachChart() {
            const ctx = document.getElementById('reachChart');
            if (!ctx) return;
            this.charts.reach = new Chart(ctx.getContext('2d'), {
                type: 'line',
                data: {
                    labels: ['', '', '', '', '', '', ''],
                    datasets: [{
                        data: [38, 45, 42, 52, 58, 62, 72],
                        borderColor: '#10b981',
                        borderWidth: 2,
                        fill: true,
                        backgroundColor: 'rgba(16, 185, 129, 0.1)',
                        tension: 0.4,
                        pointRadius: 0
                    }]
                },
                options: { ...ChartDefaults, scales: { x: { display: false }, y: { display: false } } }
            });
        },

        createEngagementTrendsChart() {
            const ctx = document.getElementById('engagementTrendsChart');
            if (!ctx) return;
            const data = getSampleData();
            this.charts.engagementTrends = new Chart(ctx.getContext('2d'), {
                type: 'line',
                data: {
                    labels: data.engagementTrends.labels,
                    datasets: [
                        { label: 'Likes', data: data.engagementTrends.likes, borderColor: '#4facfe', backgroundColor: 'rgba(79, 172, 254, 0.1)', fill: true, tension: 0.4, pointRadius: 4, pointBackgroundColor: '#4facfe' },
                        { label: 'Comments', data: data.engagementTrends.comments, borderColor: '#ec4899', backgroundColor: 'rgba(236, 72, 153, 0.1)', fill: true, tension: 0.4, pointRadius: 4, pointBackgroundColor: '#ec4899' },
                        { label: 'Shares', data: data.engagementTrends.shares, borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', fill: true, tension: 0.4, pointRadius: 4, pointBackgroundColor: '#10b981' }
                    ]
                },
                options: {
                    ...ChartDefaults,
                    interaction: { intersect: false, mode: 'index' },
                    plugins: {
                        tooltip: {
                            backgroundColor: 'rgba(15, 15, 26, 0.9)',
                            titleColor: '#ffffff',
                            bodyColor: 'rgba(255, 255, 255, 0.7)',
                            borderColor: 'rgba(255, 255, 255, 0.1)',
                            borderWidth: 1,
                            padding: 12
                        }
                    }
                }
            });
        },

        createFollowerGrowthChart() {
            const ctx = document.getElementById('followerGrowthChart');
            if (!ctx) return;
            const data = getSampleData();
            this.charts.followerGrowth = new Chart(ctx.getContext('2d'), {
                type: 'bar',
                data: {
                    labels: data.followerGrowth.labels,
                    datasets: [{ data: data.followerGrowth.data, backgroundColor: ['rgba(79, 172, 254, 0.8)', 'rgba(168, 85, 247, 0.8)', 'rgba(236, 72, 153, 0.8)', 'rgba(16, 185, 129, 0.8)'], borderRadius: 8 }]
                },
                options: {
                    ...ChartDefaults,
                    scales: {
                        x: { grid: { display: false }, ticks: { color: 'rgba(255, 255, 255, 0.5)' } },
                        y: { ticks: { color: 'rgba(255, 255, 255, 0.5)', callback: v => (v / 1000) + 'K' } }
                    }
                }
            });
        },

        createDemographicsChart() {
            const ctx = document.getElementById('demographicsChart');
            if (!ctx) return;
            const data = getSampleData();
            this.charts.demographics = new Chart(ctx.getContext('2d'), {
                type: 'doughnut',
                data: {
                    labels: data.demographics.labels,
                    datasets: [{ data: data.demographics.data, backgroundColor: ['rgba(79, 172, 254, 0.8)', 'rgba(168, 85, 247, 0.8)', 'rgba(236, 72, 153, 0.8)', 'rgba(16, 185, 129, 0.8)', 'rgba(249, 115, 22, 0.8)'], borderColor: '#0f0f1a', borderWidth: 3 }]
                },
                options: {
                    responsive: true,
                    cutout: '65%',
                    plugins: {
                        legend: { position: 'right', labels: { color: 'rgba(255, 255, 255, 0.7)', padding: 12 } }
                    }
                }
            });
        },

        createPostPerformanceChart() {
            const ctx = document.getElementById('postPerformanceChart');
            if (!ctx) return;
            const data = getSampleData();
            this.charts.postPerformance = new Chart(ctx.getContext('2d'), {
                type: 'radar',
                data: {
                    labels: data.postPerformance.labels,
                    datasets: [{ data: data.postPerformance.data, backgroundColor: 'rgba(79, 172, 254, 0.2)', borderColor: '#4facfe', borderWidth: 2, pointBackgroundColor: '#4facfe' }]
                },
                options: {
                    responsive: true,
                    scales: {
                        r: { angleLines: { color: 'rgba(255, 255, 255, 0.1)' }, grid: { color: 'rgba(255, 255, 255, 0.1)' }, pointLabels: { color: 'rgba(255, 255, 255, 0.7)' }, ticks: { display: false }, suggestedMin: 0, suggestedMax: 100 }
                    }
                }
            });
        },

        createContentDistributionChart() {
            const ctx = document.getElementById('contentDistributionChart');
            if (!ctx) return;
            const data = getSampleData();
            this.charts.contentDistribution = new Chart(ctx.getContext('2d'), {
                type: 'pie',
                data: {
                    labels: data.contentDistribution.labels,
                    datasets: [{ data: data.contentDistribution.data, backgroundColor: ['rgba(79, 172, 254, 0.8)', 'rgba(236, 72, 153, 0.8)', 'rgba(168, 85, 247, 0.8)', 'rgba(16, 185, 129, 0.8)'], borderColor: '#0f0f1a', borderWidth: 3 }]
                },
                options: {
                    responsive: true,
                    plugins: { legend: { position: 'bottom', labels: { color: 'rgba(255, 255, 255, 0.7)', padding: 16 } } }
                }
            });
        },

        createAll() {
            this.createFollowersChart();
            this.createEngagementChart();
            this.createPostsChart();
            this.createReachChart();
            this.createEngagementTrendsChart();
            this.createFollowerGrowthChart();
            this.createDemographicsChart();
            this.createPostPerformanceChart();
            this.createContentDistributionChart();
        },

        destroyAll() {
            Object.values(this.charts).forEach(chart => {
                if (chart) chart.destroy();
            });
            this.charts = {};
        },

        updateData(chartId, data) {
            const chart = this.charts[chartId];
            if (chart) {
                chart.data.datasets[0].data = data;
                chart.update();
            }
        }
    };

    function animateCounters() {
        const counters = document.querySelectorAll('.counter');
        const duration = 2000;
        const frameDuration = 1000 / 60;
        const totalFrames = duration / frameDuration;

        counters.forEach(counter => {
            const target = parseFloat(counter.dataset.target);
            const isDecimal = counter.dataset.decimal === 'true';
            let frame = 0;

            const animate = () => {
                frame++;
                const progress = frame / totalFrames;
                const easeOut = 1 - Math.pow(1 - progress, 3);
                const current = target * easeOut;
                counter.textContent = isDecimal ? current.toFixed(1) : Math.floor(current).toLocaleString();

                if (frame < totalFrames) {
                    requestAnimationFrame(animate);
                } else {
                    counter.textContent = isDecimal ? target.toFixed(1) : target.toLocaleString();
                }
            };

            setTimeout(animate, 500);
        });
    }

    function renderPostsTable(posts) {
        const tbody = document.getElementById('postsTableBody');
        if (!tbody) return;

        tbody.innerHTML = posts.map(post => `
            <tr>
                <td>
                    <div class="post-info">
                        <div class="post-thumbnail" style="background: linear-gradient(135deg, ${getRandomGradient()}); display: flex; align-items: center; justify-content: center;">
                            <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" style="width: 20px; height: 20px;">
                                <rect x="3" y="3" width="18" height="18" rx="2"/>
                                <circle cx="8.5" cy="8.5" r="1.5"/>
                                <path d="M21 15l-5-5L5 21"/>
                            </svg>
                        </div>
                        <span class="post-text">${Validator.sanitize(post.text)}</span>
                    </div>
                </td>
                <td>
                    <span class="platform-badge ${post.platform}">
                        ${getPlatformIcon(post.platform)}
                        ${post.platform.charAt(0).toUpperCase() + post.platform.slice(1)}
                    </span>
                </td>
                <td>${Validator.sanitize(post.reach)}</td>
                <td>
                    <div class="engagement-bar">
                        <span>${post.engagement}%</span>
                        <div class="bar">
                            <div class="bar-fill ${getEngagementLevel(post.engagement)}" style="width: ${post.engagement}%"></div>
                        </div>
                    </div>
                </td>
                <td>${Validator.sanitize(post.date)}</td>
            </tr>
        `).join('');
    }

    function getRandomGradient() {
        const gradients = [
            'rgba(79, 172, 254, 0.5), rgba(168, 85, 247, 0.5)',
            'rgba(236, 72, 153, 0.5), rgba(168, 85, 247, 0.5)',
            'rgba(16, 185, 129, 0.5), rgba(79, 172, 254, 0.5)',
            'rgba(249, 115, 22, 0.5), rgba(236, 72, 153, 0.5)'
        ];
        return gradients[Math.floor(Math.random() * gradients.length)];
    }

    function getPlatformIcon(platform) {
        const icons = {
            instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 14px; height: 14px;"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="18" cy="6" r="1.5"/></svg>',
            twitter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 14px; height: 14px;"><path d="M23 3a10.9 10.9 0 01-3.14 1.53 4.48 4.48 0 00-7.86 3v1A10.66 10.66 0 013 4s-4 9 5 13a11.64 11.64 0 01-7 2c9 5 20 0 20-11.5a4.5 4.5 0 00-.08-.83A7.72 7.72 0 0023 3z"/></svg>',
            facebook: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 14px; height: 14px;"><path d="M18 2h-3a5 5 0 00-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 011-1h3z"/></svg>',
            linkedin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 14px; height: 14px;"><path d="M16 8a6 6 0 016 6v7h-4v-7a2 2 0 00-2-2 2 2 0 00-2 2v7h-4v-7a6 6 0 016-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/></svg>'
        };
        return icons[platform] || '';
    }

    function getEngagementLevel(engagement) {
        if (engagement >= 80) return 'high';
        if (engagement >= 60) return 'medium';
        return 'low';
    }

    function initNavigation() {
        const navItems = document.querySelectorAll('.nav-item');
        navItems.forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const section = item.dataset.section;
                navItems.forEach(nav => nav.classList.remove('active'));
                item.classList.add('active');
                StateManager.setState({ currentSection: section });

                if (section === 'settings') {
                    openSettingsModal();
                }
            });
        });
    }

    function initMobileMenu() {
        const menuToggle = document.getElementById('menuToggle');
        const sidebar = document.getElementById('sidebar');

        if (menuToggle && sidebar) {
            menuToggle.addEventListener('click', () => {
                sidebar.classList.toggle('active');
            });

            document.addEventListener('click', (e) => {
                if (!sidebar.contains(e.target) && !menuToggle.contains(e.target)) {
                    sidebar.classList.remove('active');
                }
            });
        }
    }

    function initDatePicker() {
        const datePicker = document.getElementById('datePicker');
        const options = ['Last 7 Days', 'Last 30 Days', 'Last 90 Days', 'This Year'];
        let currentIndex = 1;

        if (datePicker) {
            datePicker.addEventListener('click', () => {
                currentIndex = (currentIndex + 1) % options.length;
                const textEl = document.getElementById('dateRangeText');
                if (textEl) textEl.textContent = options[currentIndex];
                refreshData();
            });

            datePicker.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    datePicker.click();
                }
            });
        }
    }

    function initThemeToggle() {
        const themeToggle = document.getElementById('themeToggle');
        const savedTheme = Storage.get(CONFIG.STORAGE_KEYS.THEME) || 'dark';

        document.documentElement.setAttribute('data-theme', savedTheme);
        StateManager.setState({ settings: { ...StateManager.state.settings, theme: savedTheme } });

        if (themeToggle) {
            themeToggle.addEventListener('click', () => {
                const currentTheme = document.documentElement.getAttribute('data-theme');
                const newTheme = currentTheme === 'dark' ? 'light' : 'dark';

                document.documentElement.setAttribute('data-theme', newTheme);
                Storage.set(CONFIG.STORAGE_KEYS.THEME, newTheme);
                StateManager.setState({ settings: { ...StateManager.state.settings, theme: newTheme } });

                showToast(`Theme changed to ${newTheme}`, 'success');
            });
        }
    }

    function initRefresh() {
        const refreshBtn = document.getElementById('refreshBtn');

        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => {
                refreshData();
            });
        }
    }

    async function refreshData() {
        const refreshBtn = document.getElementById('refreshBtn');

        if (refreshBtn) {
            refreshBtn.classList.add('loading');
        }

        try {
            cache.clear();
            ChartManager.destroyAll();
            ChartManager.createAll();
            animateCounters();
            renderPostsTable(getSamplePosts());

            StateManager.setState({
                lastUpdated: new Date().toISOString(),
                error: null
            });

            hideError();
            showToast('Data refreshed successfully', 'success');
            Logger.info('Data refreshed');
        } catch (error) {
            Logger.error('Refresh failed:', error);
            showError('Failed to refresh data: ' + error.message);
        } finally {
            if (refreshBtn) {
                refreshBtn.classList.remove('loading');
            }
        }
    }

    function initPlatformFilter() {
        const filter = document.getElementById('platformFilter');

        if (filter) {
            filter.addEventListener('change', () => {
                const platform = filter.value;
                const posts = getSamplePosts();

                if (platform === 'all') {
                    renderPostsTable(posts);
                } else {
                    renderPostsTable(posts.filter(p => p.platform === platform));
                }
            });
        }
    }

    function initSettingsModal() {
        const settingsModal = document.getElementById('settingsModal');
        const closeBtn = document.getElementById('closeSettings');
        const cancelBtn = document.getElementById('cancelSettings');
        const saveBtn = document.getElementById('saveSettings');
        const navItem = document.querySelector('[data-section="settings"]');

        const openModal = () => {
            if (settingsModal) {
                const settings = StateManager.state.settings;
                document.getElementById('themeSelect').value = settings.theme;
                document.getElementById('refreshInterval').value = settings.refreshInterval;
                document.getElementById('dataRetention').value = settings.dataRetention;
                settingsModal.classList.add('visible');
            }
        };

        const closeModal = () => {
            if (settingsModal) {
                settingsModal.classList.remove('visible');
            }
        };

        if (navItem) {
            navItem.addEventListener('click', (e) => {
                e.preventDefault();
                openModal();
            });
        }

        if (closeBtn) closeBtn.addEventListener('click', closeModal);
        if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
        if (settingsModal) {
            settingsModal.addEventListener('click', (e) => {
                if (e.target === settingsModal) closeModal();
            });
        }

        if (saveBtn) {
            saveBtn.addEventListener('click', () => {
                const newSettings = {
                    theme: document.getElementById('themeSelect').value,
                    refreshInterval: parseInt(document.getElementById('refreshInterval').value),
                    dataRetention: parseInt(document.getElementById('dataRetention').value)
                };

                StateManager.setState({ settings: newSettings });
                Storage.set(CONFIG.STORAGE_KEYS.SETTINGS, newSettings);

                document.documentElement.setAttribute('data-theme', newSettings.theme);
                Storage.set(CONFIG.STORAGE_KEYS.THEME, newSettings.theme);

                closeModal();
                showToast('Settings saved successfully', 'success');
                Logger.info('Settings saved:', newSettings);
            });
        }
    }

    function initLogout() {
        const logoutBtn = document.getElementById('logoutBtn');

        if (logoutBtn) {
            logoutBtn.addEventListener('click', async () => {
                await auth.logout();
                showToast('Logged out successfully', 'info');
                wsManager.disconnect();
            });
        }
    }

    function showError(message) {
        const errorBanner = document.getElementById('errorBanner');
        const errorMessage = document.getElementById('errorMessage');

        if (errorBanner && errorMessage) {
            errorMessage.textContent = message;
            errorBanner.classList.add('visible');
            StateManager.setState({ error });
        }
    }

    function hideError() {
        const errorBanner = document.getElementById('errorBanner');
        if (errorBanner) {
            errorBanner.classList.remove('visible');
        }
    }

    function initErrorDismiss() {
        const dismissBtn = document.getElementById('dismissError');
        if (dismissBtn) {
            dismissBtn.addEventListener('click', hideError);
        }
    }

    function showToast(message, type = 'info') {
        const container = document.getElementById('toastContainer');
        if (!container) return;

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;

        const icons = {
            success: '<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg>',
            error: '<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
            info: '<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>'
        };

        toast.innerHTML = `
            ${icons[type] || icons.info}
            <span class="toast-message">${Validator.sanitize(message)}</span>
        `;

        container.appendChild(toast);

        setTimeout(() => {
            toast.style.animation = 'slideIn 0.3s ease reverse';
            setTimeout(() => toast.remove(), 300);
        }, 5000);
    }

    function initWebSocket() {
        wsManager.on('metrics', (data) => {
            Logger.info('Real-time metrics update:', data);
            StateManager.setState({ metrics: data });
        });

        wsManager.on('notification', (data) => {
            showToast(data.message, 'info');
            updateNotificationBadge();
        });

        wsManager.on('alert', (data) => {
            showToast(data.message, 'error');
        });

        if (auth.isAuthenticated()) {
            wsManager.connect();
        }
    }

    function updateNotificationBadge() {
        const badge = document.getElementById('notificationBadge');
        if (badge) {
            const count = parseInt(badge.textContent) + 1;
            badge.textContent = count;
        }
    }

    function initSearch() {
        const searchInput = document.getElementById('searchInput');

        if (searchInput) {
            let debounceTimer;

            searchInput.addEventListener('input', () => {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => {
                    const query = Validator.sanitize(searchInput.value);
                    if (query.length >= 2) {
                        performSearch(query);
                    }
                }, 300);
            });
        }
    }

    function performSearch(query) {
        Logger.info('Searching for:', query);
    }

    function initSettings() {
        const savedSettings = Storage.get(CONFIG.STORAGE_KEYS.SETTINGS);
        if (savedSettings) {
            StateManager.setState({ settings: savedSettings });
        }
    }

    function hideLoading() {
        const overlay = document.getElementById('loadingOverlay');
        if (overlay) {
            overlay.classList.add('hidden');
            setTimeout(() => {
                overlay.style.display = 'none';
            }, 300);
        }
    }

    async function init() {
        Logger.info('Initializing Social Media Dashboard...');

        try {
            initSettings();
            initThemeToggle();
            initNavigation();
            initMobileMenu();
            initDatePicker();
            initRefresh();
            initPlatformFilter();
            initSettingsModal();
            initLogout();
            initErrorDismiss();
            initSearch();
            initWebSocket();

            await new Promise(resolve => setTimeout(resolve, 500));

            ChartManager.createAll();
            animateCounters();
            renderPostsTable(getSamplePosts());

            StateManager.setState({
                posts: getSamplePosts(),
                lastUpdated: new Date().toISOString()
            });

            hideLoading();
            showToast('Dashboard loaded successfully', 'success');
            Logger.info('Dashboard initialized successfully');
        } catch (error) {
            Logger.error('Initialization failed:', error);
            showError('Failed to initialize dashboard');
            hideLoading();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.Dashboard = {
        refresh: refreshData,
        showToast,
        auth,
        api: API,
        state: StateManager,
        logger: Logger,
        ws: wsManager
    };
})();
