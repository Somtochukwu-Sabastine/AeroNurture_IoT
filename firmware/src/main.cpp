#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <DHT.h>

// Sensor Config
#define DHTPIN 4
#define DHTTYPE DHT22
DHT dht(DHTPIN, DHTTYPE);

// Ultrasonic Water Sensor Config
#define TRIG_PIN 5
#define ECHO_PIN 18
#define MAX_TANK_DEPTH_MM 150.0

// Actuator Config
#define FOGGER_RELAY_PIN 19
#define MANUAL_OVERRIDE_BTN_PIN 21

bool foggerState = false;
bool manualOverride = false;
unsigned long foggerTimerEnd = 0;

// Wi-Fi Config
const char* ssid = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";

// MQTT Config
const char* mqtt_server = "YOUR_MQTT_BROKER_IP";
const int mqtt_port = 1883;

WiFiClient espClient;
PubSubClient client(espClient);

#include <time.h>
const char* ntpServer = "pool.ntp.org";
const long  gmtOffset_sec = 0;
const int   daylightOffset_sec = 3600;

void setup_wifi() {
  delay(10);
  Serial.println();
  Serial.print("Connecting to ");
  Serial.println(ssid);

  WiFi.begin(ssid, password);

  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }

  Serial.println("");
  Serial.println("WiFi connected");
  Serial.println("IP address: ");
  Serial.println(WiFi.localIP());
}

void callback(char* topic, byte* payload, unsigned int length) {
  Serial.print("Message arrived [");
  Serial.print(topic);
  Serial.print("] ");
  
  // Parse JSON Action Hooks here
  JsonDocument doc;
  DeserializationError error = deserializeJson(doc, payload, length);
  
  if (error) {
    Serial.print("deserializeJson() failed: ");
    Serial.println(error.c_str());
    return;
  }
  
  // Phase 5 Action Hook Evaluation
  JsonArray commands = doc["commands"];
  for (JsonObject cmd : commands) {
    const char* target = cmd["target"];
    const char* action = cmd["action"];
    
    if (target && action) {
      if (strcmp(target, "ultrasonic_fogger") == 0 && strcmp(action, "TRIGGER_CYCLE") == 0) {
        int duration = cmd["duration_seconds"] | 30;
        if (!manualOverride) {
          foggerState = true;
          foggerTimerEnd = millis() + (duration * 1000);
          digitalWrite(FOGGER_RELAY_PIN, HIGH);
          Serial.printf("Backend Hook: Fogger ON for %d sec\n", duration);
        }
      }
    }
  }
}

void reconnect() {
  while (!client.connected()) {
    Serial.print("Attempting MQTT connection...");
    // Connect with device ID from our schema
    if (client.connect("esp32_aero_01")) {
      Serial.println("connected");
      // Subscribe to backend command hooks
      client.subscribe("aeroponics/commands");
    } else {
      Serial.print("failed, rc=");
      Serial.print(client.state());
      Serial.println(" try again in 5 seconds");
      delay(5000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  
  // Initialize Sensors
  dht.begin();
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  // Initialize Actuators
  pinMode(FOGGER_RELAY_PIN, OUTPUT);
  pinMode(MANUAL_OVERRIDE_BTN_PIN, INPUT_PULLUP);
  digitalWrite(FOGGER_RELAY_PIN, LOW);

  setup_wifi();
  configTime(gmtOffset_sec, daylightOffset_sec, ntpServer);
  client.setServer(mqtt_server, mqtt_port);
  client.setCallback(callback);
}

void loop() {
  if (!client.connected()) {
    reconnect();
  }
  client.loop();
  
  // Actuator Manual Override & Timer (Phase 4)
  static int lastBtnState = HIGH;
  int btnState = digitalRead(MANUAL_OVERRIDE_BTN_PIN);
  if (btnState == LOW && lastBtnState == HIGH) {
    manualOverride = !manualOverride;
    foggerState = manualOverride;
    digitalWrite(FOGGER_RELAY_PIN, foggerState ? HIGH : LOW);
    Serial.printf("Manual Override: %s\n", foggerState ? "ON" : "OFF");
    delay(50); // Debounce
  }
  lastBtnState = btnState;

  if (!manualOverride) {
    if (foggerState && millis() > foggerTimerEnd) {
      foggerState = false;
      digitalWrite(FOGGER_RELAY_PIN, LOW);
      Serial.println("Fogger timer expired. Turned OFF.");
    }
  }
  
  // Sensor Readings (Phase 3)
  static unsigned long last_publish = 0;
  if (millis() - last_publish > 60000) {
    last_publish = millis();
    
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    
    digitalWrite(TRIG_PIN, LOW);
    delayMicroseconds(2);
    digitalWrite(TRIG_PIN, HIGH);
    delayMicroseconds(10);
    digitalWrite(TRIG_PIN, LOW);
    long duration = pulseIn(ECHO_PIN, HIGH, 30000);
    float water_level_mm = MAX_TANK_DEPTH_MM - ((duration * 0.034 / 2) * 10.0);
    
    Serial.printf("Temp: %.1fC, Hum: %.1f%%, Water: %.1fmm\n", t, h, water_level_mm);
    
    // Phase 5: Serialize JSON to Backend
    JsonDocument payload;
    payload["device_id"] = "esp32_aero_01";
    
    struct tm timeinfo;
    if(!getLocalTime(&timeinfo)){
      payload["timestamp"] = 0;
    } else {
      time_t now;
      time(&now);
      payload["timestamp"] = now;
    }

    JsonObject telemetry = payload["telemetry"].to<JsonObject>();
    telemetry["temperature_c"] = t;
    telemetry["humidity_percent"] = h;
    telemetry["water_level_mm"] = water_level_mm;
    telemetry["water_level_status"] = water_level_mm > 50 ? "NORMAL" : "LOW";

    JsonObject actuators = payload["actuators"].to<JsonObject>();
    actuators["ultrasonic_fogger_active"] = foggerState;
    actuators["last_cycle_duration_sec"] = 0;

    JsonObject diagnostics = payload["diagnostics"].to<JsonObject>();
    diagnostics["uptime_sec"] = millis() / 1000;
    diagnostics["wifi_rssi_dbm"] = WiFi.RSSI();

    char buffer[512];
    serializeJson(payload, buffer);
    client.publish("aeroponics/telemetry", buffer);
    Serial.println("Published Telemetry");
  }
}
