const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const mqtt = require('mqtt');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// For demonstration, we'll use a public Mosquitto broker as the transport layer
// In a real local setup, replace with local broker IP e.g. mqtt://192.168.1.50
const mqttClient = mqtt.connect('mqtt://test.mosquitto.org');

const TELEMETRY_TOPIC = "aeroponics/telemetry";
const COMMAND_TOPIC = "aeroponics/commands";

mqttClient.on('connect', () => {
    console.log('[Broker] Connected successfully.');
    mqttClient.subscribe(TELEMETRY_TOPIC, (err) => {
        if (!err) {
            console.log(`[Broker] Subscribed to topic: ${TELEMETRY_TOPIC}`);
        } else {
            console.error('[Broker] Subscription error:', err);
        }
    });
});

// MQTT -> WebSocket Bridge & Active Logic
mqttClient.on('message', (topic, message) => {
    if (topic === TELEMETRY_TOPIC) {
        try {
            const data = JSON.parse(message.toString());
            console.log('\n[MQTT Received] Telemetry Update:', data.device_id);
            
            // AI Action Hook Evaluator
            // Misting Logic: If humidity < 60% and fogger not active -> Trigger Fogger 30s
            if (data.telemetry && data.telemetry.humidity_percent < 60) {
                if (data.actuators && !data.actuators.ultrasonic_fogger_active) {
                    console.log('>>> [AI LOGIC] Humidity critically low. Dispatching Misting Hook.');
                    
                    const actionHook = {
                        "device_id": data.device_id,
                        "action_id": `act_${Date.now()}`,
                        "commands": [
                            {
                                "target": "ultrasonic_fogger",
                                "action": "TRIGGER_CYCLE",
                                "duration_seconds": 30,
                                "priority": "HIGH",
                                "reason": "humidity_below_optimal_threshold"
                            }
                        ]
                    };
                    
                    // Publish hook back to ESP32
                    mqttClient.publish(COMMAND_TOPIC, JSON.stringify(actionHook));
                    console.log(`[Broker] Published Action Hook to ${COMMAND_TOPIC}`);
                }
            }
            
            // Broadcast telemetry down to the Dashboard WebUI
            io.emit('telemetry_update', data);
        } catch (e) {
            console.error('[Broker] Failed to parse MQTT message:', e);
        }
    }
});

// WebSocket -> MQTT Bridge (For Manual Dashboard overrides)
io.on('connection', (socket) => {
    console.log('[WebSockets] Dashboard connected:', socket.id);
    
    socket.on('manual_trigger', (payload) => {
        console.log('[WebSockets Received] Manual trigger request from Frontend.');
        
        const actionHook = {
            "device_id": "esp32_aero_01",
            "action_id": `act_manual_${Date.now()}`,
            "commands": [
                {
                    "target": "ultrasonic_fogger",
                    "action": "TRIGGER_CYCLE",
                    "duration_seconds": 30,
                    "priority": "HIGH",
                    "reason": "manual_override_from_dashboard"
                }
            ]
        };
        
        mqttClient.publish(COMMAND_TOPIC, JSON.stringify(actionHook));
    });
    
    socket.on('disconnect', () => {
        console.log('[WebSockets] Dashboard disconnected.');
    });
});

const PORT = 4000;
server.listen(PORT, () => {
    console.log(`Antigravity Aero-Nurture Backend is running on port ${PORT}`);
});
