document.addEventListener('DOMContentLoaded', () => {
    const triggerBtn = document.getElementById('trigger-btn');
    const foggerOrb = document.getElementById('fogger-orb');
    const foggerStateText = document.getElementById('fogger-state');
    const syncVal = document.getElementById('sync-val');

    // Mocks fetching the ESP32 JSON payload via Antigravity backend
    const mockTelemetryData = {
        device_id: "esp32_aero_01",
        timestamp: Math.floor(Date.now() / 1000),
        telemetry: {
            temperature_c: 23.1,
            humidity_percent: 59.8, // Drops below 60% to test our loop logic
            water_level_mm: 115.5,
            water_level_status: "NORMAL"
        },
        actuators: {
            ultrasonic_fogger_active: false,
            last_cycle_duration_sec: 300
        },
        diagnostics: {
            uptime_sec: 87500,
            wifi_rssi_dbm: -62
        }
    };

    function updateDashboard(data) {
        // Update Telemetry
        document.getElementById('temp-val').innerText = `${data.telemetry.temperature_c}°C`;
        document.getElementById('hum-val').innerText = `${data.telemetry.humidity_percent}%`;
        document.getElementById('water-val').innerText = `${data.telemetry.water_level_mm} mm`;
        document.getElementById('water-status').innerText = data.telemetry.water_level_status;

        // Update Diagnostics
        const hours = Math.floor(data.diagnostics.uptime_sec / 3600);
        const mins = Math.floor((data.diagnostics.uptime_sec % 3600) / 60);
        document.getElementById('uptime-val').innerText = `${hours}h ${mins}m`;
        document.getElementById('rssi-val').innerText = `${data.diagnostics.wifi_rssi_dbm} dBm`;

        const now = new Date();
        syncVal.innerText = now.toLocaleTimeString();

        // Check our explicit Misting Logic Rule (Hum < 60%)
        if (data.telemetry.humidity_percent < 60 && !data.actuators.ultrasonic_fogger_active) {
            console.log("AI Logic: Triggering Fogger for 30 seconds due to low humidity.");
            simulateBackendActionHook();
        }
    }

    function toggleFoggerUI(isActive) {
        if (isActive) {
            foggerOrb.classList.add('active');
            foggerStateText.innerText = "ACTIVE RUNNING";
            foggerStateText.style.color = "var(--primary)";
        } else {
            foggerOrb.classList.remove('active');
            foggerStateText.innerText = "INACTIVE";
            foggerStateText.style.color = "white";
        }
    }

    function simulateBackendActionHook() {
        if (foggerOrb.classList.contains('active')) return;
        
        triggerBtn.innerText = "DISPATCHING HOOK...";
        setTimeout(() => {
            toggleFoggerUI(true);
            triggerBtn.innerText = "CYCLE IN PROGRESS";
            
            // Turn off after 5 seconds to simulate cycle completing
            setTimeout(() => {
                toggleFoggerUI(false);
                triggerBtn.innerText = "TRIGGER MANUAL CYCLE";
            }, 5000);
            
        }, 800);
    }

    triggerBtn.addEventListener('click', () => {
        simulateBackendActionHook();
    });

    // Initial load
    setTimeout(() => {
        updateDashboard(mockTelemetryData);
    }, 1000);
    
    // Simulate periodic polling & data jitter
    setInterval(() => {
        mockTelemetryData.telemetry.temperature_c = +(mockTelemetryData.telemetry.temperature_c + (Math.random() - 0.5) * 0.2).toFixed(1);
        mockTelemetryData.telemetry.humidity_percent = +(mockTelemetryData.telemetry.humidity_percent + (Math.random() - 0.5) * 0.5).toFixed(1);
        
        updateDashboard(mockTelemetryData);
    }, 5000);
});
