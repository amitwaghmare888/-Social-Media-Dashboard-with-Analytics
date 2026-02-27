# Social Media Dashboard with Analytics

A production-ready social media dashboard featuring glassmorphism design, comprehensive data visualization, real-time updates, authentication, and robust error handling.

## Features

### Core Features
- **Interactive Charts**: Multiple chart types including line charts, bar charts, doughnut charts, radar charts, and pie charts
- **Glassmorphism UI**: Frosted glass effects with blurred backgrounds, subtle gradients, and translucent cards
- **Animated Counters**: Smooth number animations for key metrics
- **Responsive Design**: Fully responsive layout that works on desktop, tablet, and mobile
- **Navigation Sidebar**: Collapsible sidebar with dashboard sections
- **Recent Posts Table**: Display of recent social media posts with engagement metrics

### Production-Ready Features
- **API Integration Layer**: Complete RESTful API client with endpoint management
- **Authentication System**: Token-based authentication with refresh token support
- **Error Handling**: Retry logic with exponential backoff for failed requests
- **Data Caching**: Efficient caching system with TTL support
- **Real-time Updates**: WebSocket support for live data streaming
- **State Management**: Centralized state management for complex data flows
- **Logging System**: Comprehensive logging with different log levels
- **Input Validation**: Sanitization and validation for all user inputs
- **Local Storage Persistence**: Settings and session data persistence
- **Theme Switching**: Dark/Light theme toggle with system preference support
- **Platform Filtering**: Filter posts by social media platform

## Project Structure

```
social-media-dashboard/
├── index.html          # Main dashboard HTML structure with accessibility
├── styles.css          # Glassmorphism styling with theme support
├── script.js           # Complete JavaScript with all production features
└── README.md          # This documentation
```

## Technologies Used

- **HTML5**: Semantic HTML with accessibility features
- **CSS3**: Advanced CSS including backdrop-filter, custom properties, and animations
- **JavaScript (ES6+)**: Modern JavaScript with classes and modules
- **Chart.js 4.4.1**: Open source charting library
- **Google Fonts (Inter)**: Modern typography

## Getting Started

### Prerequisites
- A modern web browser (Chrome, Firefox, Safari, Edge)
- Internet connection (for loading Chart.js and Google Fonts)

### Installation

1. Clone or download this repository
2. Navigate to the `social-media-dashboard` folder
3. Open `index.html` in your web browser

### Running the Project

Simply open the `index.html` file in any web browser:

```bash
# Direct file access
file:///path/to/social-media-dashboard/index.html

# Using a local server
python -m http.server 8000
# or
npx http-server
# or
php -S localhost:8000
```

Then open `http://localhost:8000` in your browser.

## Configuration

### API Configuration

Update the `CONFIG` object in `script.js` to connect to your backend:

```javascript
const CONFIG = {
    API_BASE_URL: 'https://your-api.example.com/v1',
    WS_URL: 'wss://your-websocket.example.com',
    CACHE_DURATION: 5 * 60 * 1000,
    RETRY_ATTEMPTS: 3,
    RETRY_DELAY: 1000,
    AUTO_REFRESH_INTERVAL: 30000,
    // ...
};
```

### WebSocket Events

The dashboard listens for these WebSocket events:

```javascript
wsManager.on('metrics', (data) => {
    // Real-time metric updates
});

wsManager.on('notification', (data) => {
    // Push notifications
});

wsManager.on('alert', (data) => {
    // System alerts
});
```

## API Integration

### Making API Requests

```javascript
// GET request
const data = await API.get('/endpoint');

// POST request
const result = await API.post('/endpoint', { key: 'value' });

// With retry logic (default)
const cached = await API.get('/endpoint');

// Bypass cache
const fresh = await API.get('/endpoint', { noCache: true });
```

### Authentication

```javascript
// Login
const result = await auth.login({ email: 'user@example.com', password: 'password' });

// Check authentication
if (auth.isAuthenticated()) {
    const user = auth.getUser();
}

// Logout
await auth.logout();
```

## State Management

```javascript
// Get current state
const state = StateManager.getState();

// Subscribe to state changes
const unsubscribe = StateManager.subscribe('metrics', (newValue, oldValue) => {
    console.log('Metrics updated:', newValue);
});

// Update state
StateManager.setState({ metrics: newMetrics });

// Unsubscribe
unsubscribe();
```

## Logging

```javascript
Logger.debug('Debug message');
Logger.info('Info message');
Logger.warn('Warning message');
Logger.error('Error message');
```

## Customization

### Changing Sample Data

Edit the `getSampleData()` and `getSamplePosts()` functions in `script.js`:

```javascript
function getSampleData() {
    return {
        engagementTrends: {
            labels: ['Jan 1', 'Jan 5', 'Jan 10'],
            likes: [4200, 4800, 5100],
            // ...
        }
    };
}
```

### Modifying Colors

Update CSS custom properties in `styles.css`:

```css
:root {
    --accent-blue: #4facfe;
    --accent-purple: #a855f7;
    --accent-pink: #ec4899;
    --accent-green: #10b981;
}
```

### Adding New Charts

1. Add a canvas element in `index.html`
2. Create a new chart function in `ChartManager`
3. Call the function in `ChartManager.createAll()`

## Browser Support

- Chrome (latest) ✓
- Firefox (latest) ✓
- Safari (latest) ✓
- Edge (latest) ✓

### Accessibility

The dashboard includes:
- ARIA labels and roles
- Keyboard navigation support
- Focus management
- Screen reader compatibility
- Reduced motion support

## Security Features

- Input sanitization with `Validator.sanitize()`
- Token-based authentication
- Secure token storage
- HTTPS-ready configuration
- XSS protection

## Performance Optimizations

- Data caching with TTL
- Lazy loading for charts
- Debounced search input
- Request retry with exponential backoff
- CSS animations with hardware acceleration

## Error Handling

The dashboard handles:
- Network failures with automatic retry
- Authentication expiration with token refresh
- Invalid user input with validation messages
- WebSocket disconnection with auto-reconnect

## License

MIT License - Feel free to use this project for personal and commercial purposes.

## Credits

- [Chart.js](https://www.chartjs.org/) - Open source charting library
- [Google Fonts](https://fonts.google.com/) - Inter font family
