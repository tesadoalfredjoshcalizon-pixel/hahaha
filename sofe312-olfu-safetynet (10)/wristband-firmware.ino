// OLFU SafetyNet - Wristband Firmware (WiFi Edition)
// Hardware: ESP32-C3 SuperMini + MAX30102 + MAX30205
// ---
// REQUIRED LIBRARIES (Install via Library Manager):
// 1. "SparkFun MAX3010x"
// 2. "ClosedCube MAX30205"
// 3. "ArduinoJson"

#include <Wire.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <ArduinoJson.h>
#include "MAX30105.h"
#include "heartRate.h"
#include "ClosedCube_MAX30205.h"

// --- [STEP 1: CONFIGURATION] ---
const char* ssid = "YOUR_WIFI_SSID";         // <-- Change to your WiFi Name
const char* password = "YOUR_WIFI_PASSWORD"; // <-- Change to your WiFi Password

// Your specific Worker ID (Copy from the Technician Portal 'WiFi Config')
const char* workerId = "WORKER_637e6f9d-764a-471e-848e-2895c327291a"; 

// Server Endpoint (Do not change)
const char* serverUrl = "https://ais-pre-2wjcgsuanamuibwbvwbv2u-166244111049.asia-east1.run.app/api/telemetry";

// --- [GLOBAL OBJECTS] ---
MAX30105 particleSensor;
ClosedCube_MAX30205 tempSensor;

// Vitals Variables
long lastBeat = 0;
float beatsPerMinute;
int beatAvg = 0; // The variable for average BPM
float spo2 = 0;
const byte RATE_SIZE = 4;
byte rates[RATE_SIZE];
byte rateSpot = 0;

void setup() {
    Serial.begin(115200);
    delay(2000);
    Serial.println("\n\n=== OLFU SAFETYNET SYSTEM START ===");
    
    // I2C Pins for ESP32-C3 SuperMini
    Wire.begin(8, 9); 
    
    // Initialize Bio-Sensors
    if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {
        Serial.println("[-] MAX30102 SENSOR NOT FOUND: Check SDA/SCL wiring (8/9)");
    } else {
        particleSensor.setup();
        particleSensor.setPulseAmplitudeRed(0x0A);
        particleSensor.setPulseAmplitudeGreen(0);
        Serial.println("[+] MAX30102 READY");
    }
    
    // FIX: ClosedCube_MAX30205 begin() returns void, not a bool.
    tempSensor.begin(0x48); 
    Serial.println("[+] MAX30205 READY");

    // WiFi Scanner (Helps user debug why connection fails)
    Serial.println("[*] Scanning for WiFi networks...");
    int n = WiFi.scanNetworks();
    bool found = false;
    for (int i = 0; i < n; ++i) {
        if (WiFi.SSID(i) == ssid) found = true;
        Serial.printf("  - %s (%d dBm)\n", WiFi.SSID(i).c_str(), WiFi.RSSI(i));
    }
    if (!found) Serial.println("[!] WARNING: Your SSID was NOT found in the scan!");

    // WiFi Connection
    Serial.printf("[*] Connecting to WiFi: %s\n", ssid);
    WiFi.begin(ssid, password);

    int timeout = 0;
    while (WiFi.status() != WL_CONNECTED && timeout < 40) {
        delay(500);
        Serial.print(".");
        timeout++;
    }

    if (WiFi.status() == WL_CONNECTED) {
        Serial.println("\n[+] WIFI CONNECTED");
        Serial.print("[+] IP Address: ");
        Serial.println(WiFi.localIP());
    } else {
        Serial.println("\n[!] WIFI FAILED: Reconnecting in loop...");
    }
}

void loop() {
    long irValue = particleSensor.getIR();
    long redValue = particleSensor.getRed();

    // 1. Heart Rate Logic (Check for heart beat)
    if (checkForBeat(irValue) == true) {
        long delta = millis() - lastBeat;
        lastBeat = millis();
        beatsPerMinute = 60 / (delta / 1000.0);
        
        if (beatsPerMinute < 255 && beatsPerMinute > 20) {
            rates[rateSpot++] = (byte)beatsPerMinute;
            rateSpot %= RATE_SIZE;
            
            // Calculate Average BPM
            beatAvg = 0;
            for (byte x = 0; x < RATE_SIZE; x++) {
                beatAvg += rates[x];
            }
            beatAvg /= RATE_SIZE;
        }
    }

    // 2. Read Temperature and Calculate SpO2
    float bodyTemp = tempSensor.readTemperature();
    
    // Proximity check (is it on the wrist?)
    if (irValue > 10000) { 
        float ratio = (float)redValue / (float)irValue;
        float calculatedSpo2 = 104.0 - (17.0 * ratio);
        
        // Rolling average for SpO2 stability
        spo2 = (spo2 * 0.8) + (calculatedSpo2 * 0.2);
        if (spo2 > 100) spo2 = 100.0;
        if (bodyTemp > 0) bodyTemp += 0.5; // Calibration offset
    } else {
        // Reset if detached
        beatAvg = 0;
        bodyTemp = 0;
        spo2 = 0;
    }

    // 3. Cloud Sync (Run every 3 seconds)
    static unsigned long lastSyncTime = 0;
    if (millis() - lastSyncTime > 3000 && WiFi.status() == WL_CONNECTED) {
        lastSyncTime = millis();
        
        NetworkClientSecure client;
        client.setInsecure(); // Required for HTTPS on ESP32
        
        HTTPClient http;
        if (http.begin(client, serverUrl)) {
            http.addHeader("Content-Type", "application/json");

            // Build JSON Body
            StaticJsonDocument<256> jsonDoc;
            jsonDoc["workerId"] = workerId;
            jsonDoc["hr"] = beatAvg;
            jsonDoc["temp"] = bodyTemp;
            jsonDoc["spo2"] = spo2;

            String body;
            serializeJson(jsonDoc, body);

            int httpCode = http.POST(body);
            if (httpCode > 0) {
                Serial.printf("[CLOUD] OK (%d) | HR: %d TEMP: %.1f\n", httpCode, beatAvg, bodyTemp);
            } else {
                Serial.printf("[CLOUD] FAIL: %s\n", http.errorToString(httpCode).c_str());
            }
            http.end();
        }
    }

    delay(20);
}
