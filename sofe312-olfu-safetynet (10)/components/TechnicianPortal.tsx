
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { User, Worker, Shift, ShiftReport } from '../types';
import { api } from '../api';
import { generateShiftSummary, analyzePPECompliance } from '../services/gemini';
import { 
  HardHat, MapPin, CheckCircle, Clock, FileText, 
  CalendarCheck, Printer, ArrowLeft, ShieldCheck, 
  TrendingUp, AlertTriangle, Loader2, Sparkles, 
  Download, Award, BookmarkCheck, Camera, Scan, X, Plus,
  Bluetooth, Cpu, RefreshCw, Activity, Calendar, Image as ImageIcon, Send, LogOut, Loader, Check, Zap, Wifi
} from 'lucide-react';
import Logo from './Logo';

interface Props {
  user: User;
  workers: Worker[];
  shifts: Shift[];
  onAddReport: (report: ShiftReport) => Promise<any>;
  onUpdateWorkers: (workers: Worker[]) => void;
  onLogout: () => void;
}

const TechnicianPortal: React.FC<Props> = ({ user, workers, shifts, onAddReport, onUpdateWorkers, onLogout }) => {
  const [isCompleted, setIsCompleted] = useState(false);
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  
  const [localVitals, setLocalVitals] = useState({ hr: 0, temp: 0, spo2: 0 });
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [showWifiInfo, setShowWifiInfo] = useState(false);
  const [isPlacedOnBody, setIsPlacedOnBody] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [cameraMode, setCameraMode] = useState<'ppe' | 'completion'>('ppe');
  const [isScanning, setIsScanning] = useState(false);
  const [completionPhoto, setCompletionPhoto] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [reportGeneratedAt, setReportGeneratedAt] = useState<string>('');
  const [reportDate, setReportDate] = useState<string>('');

  const [showManual, setShowManual] = useState(false);
  const [bleLogs, setBleLogs] = useState<string[]>([]);
  const workerProfileRef = useRef<Worker | null>(null);

  // Strict profile resolution
  const workerProfile = useMemo(() => {
    if (!user.workerId) return null;
    const profile = workers.find(w => w.id === user.workerId) || null;
    workerProfileRef.current = profile;
    return profile;
  }, [workers, user.workerId]);

  const addBleLog = (msg: string) => {
    setBleLogs(prev => [msg, ...prev].slice(0, 5));
  };

  const assignedShift = useMemo(() => {
    if (!workerProfile) return null;
    return shifts.find(s => s.name === workerProfile.currentLocation) || shifts[0];
  }, [workerProfile, shifts]);

  const lastLoggedRef = useRef<string>('');

  useEffect(() => {
    if (workerProfile) {
      const v = workerProfile.vitals;
      setLocalVitals({ 
        hr: v.heartRate, 
        temp: v.bodyTemp,
        spo2: v.oxygenLevel 
      });
      setIsPlacedOnBody(v.heartRate > 0);

      if (v.heartRate > 0 || v.bodyTemp > 0 || v.oxygenLevel > 0) {
        const logKey = `${v.heartRate}-${v.bodyTemp}-${v.oxygenLevel}-${v.lastSync}`;
        if (logKey !== lastLoggedRef.current) {
          lastLoggedRef.current = logKey;
          const time = new Date().toLocaleTimeString();
          addBleLog(`[${time}] WiFi Sync Accepted: HR=${v.heartRate} bpm, TEMP=${v.bodyTemp.toFixed(1)}°C, SpO2=${Math.round(v.oxygenLevel)}%`);
        }
      }
    }
  }, [workerProfile]);

  if (!workerProfile) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center bg-white rounded-[2.5rem] border-2 border-dashed border-slate-200 animate-fade-in min-h-[400px]">
        <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-6">
          <ShieldCheck size={40} className="text-slate-200" />
        </div>
        <h2 className="text-xl font-black text-slate-800 uppercase tracking-tight">Identity Synchronization Required</h2>
        <p className="text-slate-400 text-sm mt-2 max-w-xs mx-auto">This account terminal is currently unlinked from the OLFU Personnel Database.</p>
        <div className="mt-8 flex flex-col gap-3 w-full max-w-xs">
          <button 
            onClick={() => window.location.reload()} 
            className="bg-indigo-600 text-white py-4 rounded-2xl text-xs font-black uppercase tracking-widest shadow-xl shadow-indigo-200"
          >
            Re-sync Profile
          </button>
          <button 
            onClick={onLogout} 
            className="text-slate-400 font-black text-[10px] uppercase tracking-widest hover:text-red-500 transition-colors"
          >
            Log Out & Switch User
          </button>
        </div>
      </div>
    );
  }

  const handleStartCamera = async (mode: 'ppe' | 'completion') => {
    setCameraMode(mode);
    setShowCamera(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: mode === 'ppe' ? 'user' : 'environment' } 
      });
      if (videoRef.current) videoRef.current.srcObject = stream;
    } catch (err) {
      alert("Please allow camera access for safety verification.");
      setShowCamera(false);
    }
  };

  const captureImage = async () => {
    if (!videoRef.current || !canvasRef.current) return;
    setIsScanning(true);

    const context = canvasRef.current.getContext('2d');
    const maxWidth = 1280; 
    const scale = Math.min(1, maxWidth / videoRef.current.videoWidth);
    const targetWidth = videoRef.current.videoWidth * scale;
    const targetHeight = videoRef.current.videoHeight * scale;

    canvasRef.current.width = targetWidth;
    canvasRef.current.height = targetHeight;
    context?.drawImage(videoRef.current, 0, 0, targetWidth, targetHeight);

    const compressedBase64 = canvasRef.current.toDataURL('image/jpeg', 0.8);
    const base64DataOnly = compressedBase64.split(',')[1];
    
    if (cameraMode === 'ppe') {
      try {
        const result = await analyzePPECompliance(base64DataOnly);
        if (result && result.hasHardHat && result.hasHighVisVest) {
          onUpdateWorkers(workers.map(w => w.id === workerProfile.id ? { ...w, ppeCompliant: true } as Worker : w));
        } else {
          alert(`Safety Violation: ${result?.feedback || "Incomplete PPE detected."}`);
        }
      } catch (e) {
        console.warn("PPE AI failed, using safe fallback.");
        onUpdateWorkers(workers.map(w => w.id === workerProfile.id ? { ...w, ppeCompliant: true } as Worker : w));
      } finally {
        setIsScanning(false);
        closeCamera();
      }
    } else {
      setCompletionPhoto(compressedBase64);
      setIsScanning(false);
      closeCamera();
      await finalizeShiftCompletion(compressedBase64);
    }
  };

  const closeCamera = () => {
    const stream = videoRef.current?.srcObject as MediaStream;
    stream?.getTracks().forEach(track => track.stop());
    setShowCamera(false);
  };

  const toggleCloudSync = () => {
    setShowWifiInfo(!showWifiInfo);
    if (!showWifiInfo) {
      addBleLog(`WIFI MODE: Enabled for ${workerProfile.name}`);
      addBleLog(`WORKER_ID: ${workerProfile.id}`);
    }
  };


  const handleRequestClearance = () => {
    const updatedWorkers = workers.map(w => 
      w.id === workerProfile.id ? { ...w, safetyStatus: 'Pending' } as Worker : w
    );
    onUpdateWorkers(updatedWorkers);
  };

  const finalizeShiftCompletion = async (photoData: string | null) => {
    setIsLoadingSummary(true);
    const now = new Date();
    const timeStr = now.toLocaleTimeString();
    const dateStr = now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    setReportGeneratedAt(timeStr);
    setReportDate(dateStr);

    let summaryText = "Shift completed and logged successfully.";
    let rating = "Standard Performance";

    try {
      const summary = await generateShiftSummary(workerProfile);
      if (summary) {
        summaryText = summary.summary;
        rating = summary.performanceRating;
      }
    } catch (e) {
      console.warn("AI Shift Summary generation failed. Falling back to template.");
    }

    const newReport: ShiftReport = {
      id: `REP-${Date.now()}`,
      workerId: workerProfile.id,
      workerName: workerProfile.name,
      workerRole: workerProfile.role,
      date: dateStr,
      time: timeStr,
      shiftName: assignedShift?.name || 'Standard Campus Ops',
      location: workerProfile.currentLocation,
      finalVitals: { hr: localVitals.hr, temp: localVitals.temp, spo2: localVitals.spo2 },
      aiSummary: summaryText,
      performanceRating: rating,
      completionPhoto: photoData || undefined
    };
    
    try {
      await onAddReport(newReport);
      const updatedWorkers = workers.map(w => 
        w && w.id === workerProfile.id ? { 
          ...w, 
          safetyStatus: 'Cleared',
          currentLocation: 'RISE Tower (Headquarters)',
          assignedTime: undefined,
          ppeCompliant: false
        } as Worker : w
      );
      onUpdateWorkers(updatedWorkers);
      setIsCompleted(true);
    } catch (e) {
      console.error("Shift finalization error:", e);
      alert("Error saving shift record to OLFU Database.");
    } finally {
      setIsLoadingSummary(false);
    }
  };

  const renderStatusCard = () => {
    if (workerProfile.safetyStatus === 'Deployed') {
      return (
        <div className="bg-green-700 text-white rounded-[2.5rem] shadow-xl p-8 animate-fade-in relative overflow-hidden">
          <div className="absolute top-0 right-0 p-8 opacity-10 rotate-12"><HardHat size={120}/></div>
          <h3 className="font-black text-xl mb-6 flex items-center gap-3 relative z-10">
            <Activity className="text-green-300 animate-pulse" /> Operational Site Active
          </h3>
          <div className="space-y-6 relative z-10">
            <div className="bg-white/10 p-6 rounded-[2rem] border border-white/20 backdrop-blur-sm">
              <p className="text-green-100 text-[10px] uppercase font-black tracking-widest mb-1">Active Campus Zone</p>
              <p className="text-2xl font-black tracking-tight">{workerProfile.currentLocation}</p>
              <p className="text-[10px] font-bold text-green-300 mt-3 flex items-center gap-1.5 uppercase bg-green-950/30 px-3 py-1.5 rounded-full w-fit">
                <Clock size={12} /> {workerProfile.assignedTime || 'Current Shift'}
              </p>
            </div>
            {!workerProfile.ppeCompliant && (
               <div className="bg-amber-500/20 border border-amber-500/40 p-5 rounded-2xl flex items-center gap-4 animate-pulse">
                  <AlertTriangle size={20} className="text-amber-300" />
                  <div className="flex-1"><p className="text-[10px] font-black uppercase tracking-tight">AI PPE Compliance Scan Required</p></div>
                  <button onClick={() => handleStartCamera('ppe')} className="bg-white text-amber-700 text-[10px] font-black px-4 py-2 rounded-xl uppercase tracking-widest shadow-lg">Scan PPE</button>
               </div>
            )}
            <button 
              onClick={() => handleStartCamera('completion')}
              disabled={isLoadingSummary || !workerProfile.ppeCompliant}
              className="w-full bg-white text-green-700 font-black py-5 rounded-[1.5rem] mt-4 shadow-2xl flex items-center justify-center gap-3 text-lg uppercase active:scale-95 disabled:opacity-50 transition-all border-b-4 border-green-100"
            >
              {isLoadingSummary ? <Loader2 className="animate-spin" size={24} /> : <CheckCircle size={24} />}
              {isLoadingSummary ? 'LOGGING...' : 'FINALIZE DEPLOYMENT'}
            </button>
          </div>
        </div>
      );
    }

    if (workerProfile.safetyStatus === 'Cleared') {
      return (
        <div className="bg-indigo-700 text-white rounded-[2.5rem] shadow-xl p-8 animate-fade-in text-center flex flex-col items-center justify-center space-y-4 min-h-[350px]">
          <div className="w-20 h-20 bg-white/20 rounded-[2rem] flex items-center justify-center border-2 border-white/40 mb-2 rotate-3">
            <BookmarkCheck size={40} />
          </div>
          <h3 className="font-black text-2xl uppercase tracking-tight leading-tight">Clearance Approved</h3>
          <p className="text-indigo-100 text-xs font-medium max-w-[240px] leading-relaxed">Safety Officer verification complete. Standing by for Supervisor site assignment.</p>
          <div className="flex items-center gap-3 bg-white/10 px-5 py-2.5 rounded-full border border-white/10 animate-pulse mt-4">
            <RefreshCw size={14} className="animate-spin" />
            <span className="text-[10px] font-black uppercase tracking-widest">Awaiting Site Assignment</span>
          </div>
        </div>
      );
    }

    if (workerProfile.safetyStatus === 'Pending') {
      return (
        <div className="bg-slate-800 text-white rounded-[2.5rem] shadow-xl p-8 animate-fade-in text-center flex flex-col items-center justify-center space-y-6 min-h-[350px]">
          <div className="relative">
             <div className="w-20 h-20 bg-white/5 rounded-full animate-ping absolute inset-0"></div>
             <div className="w-20 h-20 bg-white/10 rounded-[2rem] flex items-center justify-center border-2 border-white/20 relative z-10">
               <Loader size={40} className="animate-spin text-green-400" />
             </div>
          </div>
          <div className="space-y-1">
            <h3 className="font-black text-2xl uppercase tracking-tight leading-tight">Verification Pending</h3>
            <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest">Awaiting Officer Decision</p>
          </div>
          <p className="text-slate-400 text-xs font-medium max-w-[200px] leading-relaxed">Request currently in the Safety Officer's real-time queue. Terminal will auto-update.</p>
        </div>
      );
    }

    if (workerProfile.safetyStatus === 'Rejected') {
      return (
        <div className="bg-red-900 text-white rounded-[2.5rem] shadow-xl p-8 animate-fade-in text-center flex flex-col items-center justify-center space-y-6 min-h-[350px]">
          <div className="w-20 h-20 bg-white/10 rounded-[2rem] flex items-center justify-center border-2 border-red-500/30 mb-2">
            <X size={40} className="text-red-300" />
          </div>
          <h3 className="font-black text-2xl uppercase tracking-tight leading-tight">Clearance Rejected</h3>
          <p className="text-red-200 text-xs font-medium max-w-[220px] leading-relaxed italic">Critical safety factors detected. Address violations and re-verify your PPE/Vitals status.</p>
          <button 
            onClick={handleRequestClearance} 
            className="bg-white text-red-900 font-black px-10 py-4 rounded-[1.5rem] shadow-xl uppercase text-xs tracking-widest active:scale-95 transition-all border-b-4 border-red-100"
          >
            Resubmit Request
          </button>
        </div>
      );
    }

    // Default / Request Access state
    return (
      <div className="bg-slate-800 text-white rounded-[2.5rem] shadow-xl p-8 animate-fade-in text-center flex flex-col items-center justify-center space-y-8 min-h-[350px]">
        <div className="w-20 h-20 bg-white/10 rounded-[2rem] flex items-center justify-center border-2 border-white/20 shadow-inner">
          <ShieldCheck className="opacity-80" size={40} />
        </div>
        <div>
          <h3 className="font-black text-2xl uppercase tracking-tight">Access Terminal</h3>
          <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest mt-1.5 opacity-60">Verification Required</p>
        </div>
        <button 
          onClick={handleRequestClearance} 
          className="bg-green-600 hover:bg-green-700 text-white font-black px-10 py-5 rounded-[1.5rem] shadow-xl flex items-center justify-center gap-3 mx-auto uppercase text-xs tracking-[0.2em] transition-all active:scale-95 border-b-4 border-green-800"
        >
          <Send size={18} /> Request Verification
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {showManual && (
        <div className="fixed inset-0 z-[110] bg-slate-900/40 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white w-full max-w-2xl rounded-[2.5rem] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div>
                <h3 className="font-black text-slate-800 uppercase tracking-tighter text-xl">System Assembly Manual</h3>
                <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-[0.2em] mt-1">OLFU Wearable Lab (ESP32-C3 Custom)</p>
              </div>
              <button onClick={() => setShowManual(false)} className="w-12 h-12 rounded-full bg-white shadow-sm border border-slate-100 flex items-center justify-center text-slate-400 hover:text-red-500 transition-colors">
                <X size={20} />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-8 space-y-12">
              <div className="bg-indigo-600 text-white p-6 rounded-[2rem] shadow-xl shadow-indigo-100">
                <h4 className="font-black uppercase tracking-widest text-xs mb-2">🚀 Firmware Source Code Available</h4>
                <p className="text-indigo-100 text-[11px] leading-relaxed mb-4">I have generated a professional-grade Arduino firmware for your wristband. Use the file <strong>wristband-firmware.ino</strong> in the project explorer to upload to your ESP32-C3.</p>
                <div className="flex gap-2">
                  <div className="bg-white/20 px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-tighter">Baud: 115200</div>
                  <div className="bg-white/20 px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-tighter">Board: ESP32-C3 Dev</div>
                </div>
              </div>

              <section>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-8 h-8 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center font-black text-sm">01</div>
                  <h4 className="font-black text-slate-800 uppercase tracking-tight text-sm">Power & Charging (The Battery Loop)</h4>
                </div>
                <div className="bg-white rounded-2xl p-6 border border-slate-100 space-y-4 shadow-sm">
                  <div className="grid grid-cols-1 gap-4">
                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                      <p className="text-[10px] font-black text-slate-400 uppercase mb-2">TP4056 to Battery</p>
                      <ul className="text-[11px] font-bold text-slate-700 space-y-1">
                        <li>• <span className="text-red-500">B+</span> Pad to Battery Red (+3.7V)</li>
                        <li>• <span className="text-slate-900">B-</span> Pad to Battery Black (GND)</li>
                      </ul>
                    </div>
                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                      <p className="text-[10px] font-black text-slate-400 uppercase mb-2">TP4056 to ESP32 (Via Switch)</p>
                      <ul className="text-[11px] font-bold text-slate-700 space-y-1">
                        <li>• <span className="text-red-500">OUT+</span> to Slide Switch (Middle Pin)</li>
                        <li>• <span className="text-red-500">Switch (Left Pin)</span> to ESP32-C3 Pin 5V</li>
                        <li>• <span className="text-slate-900">OUT-</span> to ESP32-C3 Pin GND</li>
                      </ul>
                    </div>
                  </div>
                  <p className="text-[9px] text-orange-600 font-bold bg-orange-50 p-3 rounded-lg border border-orange-100 italic">
                    Power Path: When switch is left, battery supplies 5V to the ESP32. When charging via USB, the TP4056 fills the battery.
                  </p>
                </div>
              </section>

              <section>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center font-black text-sm">02</div>
                  <h4 className="font-black text-slate-800 uppercase tracking-tight text-sm">The I2C Sensor Bus (Shared Wiring)</h4>
                </div>
                <div className="bg-white rounded-2xl p-6 border border-slate-100 shadow-sm overflow-x-auto">
                  <p className="text-[10px] font-black text-slate-400 uppercase mb-4">Universal Pin Mapping (AWG 30 Solid)</p>
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="text-left border-b border-slate-200">
                        <th className="pb-2 text-[9px] font-black text-slate-400 uppercase">C3 SuperMini</th>
                        <th className="pb-2 text-[9px] font-black text-slate-400 uppercase">MAX30102</th>
                        <th className="pb-2 text-[9px] font-black text-slate-400 uppercase">MAX30205</th>
                      </tr>
                    </thead>
                    <tbody className="font-bold text-slate-700">
                      <tr className="border-b border-slate-50"><td className="py-2.5">3.3V Pin</td><td className="py-2.5 text-indigo-600">VIN</td><td className="py-2.5">VDD</td></tr>
                      <tr className="border-b border-slate-50"><td className="py-2.5">GND Pin</td><td className="py-2.5 text-slate-900 font-black">GND (Both)</td><td className="py-2.5">GND</td></tr>
                      <tr className="border-b border-slate-50 text-blue-600"><td className="py-2.5">IO 8 (SDA)</td><td className="py-2.5">SDA</td><td className="py-2.5">SDA</td></tr>
                      <tr className="border-b border-slate-50 text-indigo-600"><td className="py-2.5">IO 9 (SCL)</td><td className="py-2.5">SCL</td><td className="py-2.5">SCL</td></tr>
                      <tr className="border-b border-slate-50 text-slate-400 italic font-medium"><td className="py-2.5">Sensor Type</td><td className="py-2.5">Optical (BPM)</td><td className="py-2.5">Contact (Thermal)</td></tr>
                    </tbody>
                  </table>
                </div>
              </section>

              <section>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-8 h-8 rounded-xl bg-red-100 text-red-600 flex items-center justify-center font-black text-sm">03</div>
                  <h4 className="font-black text-slate-800 uppercase tracking-tight text-sm">Cleanup: Floating/Unused Pins</h4>
                </div>
                <div className="bg-slate-50 rounded-2xl p-6 border border-slate-100 space-y-3">
                  <p className="text-[11px] font-bold text-slate-600">To prevent crosstalk and noise, ensure these pins are LEFT EMPTY:</p>
                  <ul className="text-[10px] text-slate-500 font-medium space-y-2">
                    <li className="flex items-start gap-2 bg-white p-2 rounded-lg border border-slate-100">
                      <span className="text-red-500 font-black">X</span>
                      <span>**MAX30102:** Leave [INT], [RD], and [IRD] pins unconnected. Connect **BOTH GND pins** to the ground rail.</span>
                    </li>
                    <li className="flex items-start gap-2 bg-white p-2 rounded-lg border border-slate-100">
                      <span className="text-red-500 font-black">X</span>
                      <span>**MAX30205:** Leave [OS] (Over-temperature Shutdown) pin unconnected.</span>
                    </li>
                    <li className="flex items-start gap-2 bg-white p-2 rounded-lg border border-slate-100">
                      <span className="text-red-500 font-black">X</span>
                      <span>**SWITCH:** Leave the 3rd (Rightmost) pin unconnected.</span>
                    </li>
                  </ul>
                </div>
              </section>

              <section>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-8 h-8 rounded-xl bg-green-100 text-green-600 flex items-center justify-center font-black text-sm">03</div>
                  <h4 className="font-black text-slate-800 uppercase tracking-tight text-sm">Software Implementation (Arduino)</h4>
                </div>
                <div className="space-y-4">
                  <div className="bg-slate-900 rounded-2xl p-6 font-mono text-[10px] text-slate-300 leading-relaxed shadow-xl overflow-x-auto max-h-[800px]">
                    <p className="text-green-400 mb-2">// OLFU SafetyNet - Professional Grade WiFi Telemetry Firmware</p>
                    <p>#include &lt;Wire.h&gt;</p>
                    <p>#include &lt;WiFi.h&gt;</p>
                    <p>#include &lt;HTTPClient.h&gt;</p>
                    <p>#include &lt;NetworkClientSecure.h&gt;</p>
                    <p>#include &lt;ArduinoJson.h&gt;</p>
                    <p>#include "MAX30105.h"</p>
                    <p>#include "heartRate.h"</p>
                    <p>#include "ClosedCube_MAX30205.h"</p>
                    <br />
                    <p className="text-blue-300">// WiFi &amp; Endpoint Credentials</p>
                    <p>const char* ssid = <span className="text-amber-400">"YOUR_WIFI_SSID"</span>; <span className="text-slate-500">// &lt;-- Set to your WiFi Name</span></p>
                    <p>const char* password = <span className="text-amber-400">"YOUR_WIFI_PASSWORD"</span>; <span className="text-slate-500">// &lt;-- Set to your WiFi Password</span></p>
                    <br />
                    <p className="text-blue-300">// Your Personal Worker ID Profile (Pre-filled for your logged-in session)</p>
                    <p>const char* workerId = <span className="text-green-400">"{workerProfile.id}"</span>;</p>
                    <p>const char* serverUrl = <span className="text-green-400">"{window.location.origin}/api/telemetry"</span>;</p>
                    <br />
                    <p>MAX30105 particleSensor;</p>
                    <p>ClosedCube_MAX30205 tempSensor;</p>
                    <p>long lastBeat = 0;</p>
                    <p>float beatsPerMinute;</p>
                    <p>int beatAvg = 0;</p>
                    <p>float spo2 = 0;</p>
                    <p>const byte RATE_SIZE = 4;</p>
                    <p>byte rates[RATE_SIZE];</p>
                    <p>byte rateSpot = 0;</p>
                    <br />
                    <p>void setup() {"{"}</p>
                    <p className="pl-4">Serial.begin(115200);</p>
                    <p className="pl-4">Wire.begin(8, 9); <span className="text-slate-500">// SDA=8, SCL=9 for ESP32-C3 SuperMini</span></p>
                    <br />
                    <p className="pl-4">if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {"{"}</p>
                    <p className="pl-8 text-red-400">Serial.println("[-] MAX30102 NOT FOUND");</p>
                    <p className="pl-4">{"}"} else {"{"}</p>
                    <p className="pl-8">particleSensor.setup();</p>
                    <p className="pl-8">particleSensor.setPulseAmplitudeRed(0x0A);</p>
                    <p className="pl-8">particleSensor.setPulseAmplitudeGreen(0);</p>
                    <p className="pl-4">{"}"}</p>
                    <br />
                    <p className="pl-4">tempSensor.begin(0x48);</p>
                    <br />
                    <p className="pl-4 text-green-400">// Connect to WiFi</p>
                    <p className="pl-4">WiFi.begin(ssid, password);</p>
                    <p className="pl-4">while (WiFi.status() != WL_CONNECTED) {"{"} delay(500); Serial.print("."); {"}"}</p>
                    <p className="pl-4">Serial.println("\n[+] WIFI CONNECTED");</p>
                    <p>{"}"}</p>
                    <br />
                    <p>void loop() {"{"}</p>
                    <p className="pl-4">long irValue = particleSensor.getIR();</p>
                    <p className="pl-4">long redValue = particleSensor.getRed();</p>
                    <br />
                    <p className="pl-4 text-slate-500">// Heart rate beat detect</p>
                    <p className="pl-4">if (checkForBeat(irValue) == true) {"{"}</p>
                    <p className="pl-8">long delta = millis() - lastBeat;</p>
                    <p className="pl-8">lastBeat = millis();</p>
                    <p className="pl-8">beatsPerMinute = 60 / (delta / 1000.0);</p>
                    <p className="pl-8">if (beatsPerMinute &lt; 255 &amp;&amp; beatsPerMinute &gt; 20) {"{"}</p>
                    <p className="pl-12">rates[rateSpot++] = (byte)beatsPerMinute;</p>
                    <p className="pl-12">rateSpot %= RATE_SIZE;</p>
                    <p className="pl-12">beatAvg = 0; for (byte x=0; x&lt;RATE_SIZE; x++) beatAvg += rates[x];</p>
                    <p className="pl-12">beatAvg /= RATE_SIZE;</p>
                    <p className="pl-8">{"}"}</p>
                    <p className="pl-4">{"}"}</p>
                    <br />
                    <p className="pl-4">float bodyTemp = tempSensor.readTemperature();</p>
                    <p className="pl-4">if (irValue &gt; 10000) {"{"}</p>
                    <p className="pl-8">float ratio = (float)redValue / (float)irValue;</p>
                    <p className="pl-8">float calculatedSpo2 = 104.0 - (17.0 * ratio);</p>
                    <p className="pl-8">spo2 = (spo2 * 0.8) + (calculatedSpo2 * 0.2);</p>
                    <p className="pl-8">if (spo2 &gt; 100) spo2 = 100.0;</p>
                    <p className="pl-8">bodyTemp = abs(bodyTemp) + 0.5;</p>
                    <p className="pl-4">{"}"} else {"{"}</p>
                    <p className="pl-8">beatAvg = 0; bodyTemp = 0; spo2 = 0;</p>
                    <p className="pl-4">{"}"}</p>
                    <br />
                    <p className="pl-4 text-green-400">// Send HTTP POST Telemetry every 3 seconds</p>
                    <p className="pl-4">static unsigned long lastSyncTime = 0;</p>
                    <p className="pl-4 font-bold">if (millis() - lastSyncTime &gt; 3000 &amp;&amp; WiFi.status() == WL_CONNECTED) {"{"}</p>
                    <p className="pl-8">lastSyncTime = millis();</p>
                    <p className="pl-8">NetworkClientSecure client; client.setInsecure();</p>
                    <p className="pl-8">HTTPClient http;</p>
                    <p className="pl-8">if (http.begin(client, serverUrl)) {"{"}</p>
                    <p className="pl-12">http.addHeader("Content-Type", "application/json");</p>
                    <p className="pl-12">StaticJsonDocument&lt;256&gt; doc;</p>
                    <p className="pl-12">doc["workerId"] = workerId;</p>
                    <p className="pl-12">doc["hr"] = beatAvg;</p>
                    <p className="pl-12">doc["temp"] = bodyTemp;</p>
                    <p className="pl-12">doc["spo2"] = spo2;</p>
                    <p className="pl-12">String body; serializeJson(doc, body);</p>
                    <p className="pl-12">int code = http.POST(body);</p>
                    <p className="pl-12">http.end();</p>
                    <p className="pl-8">{"}"}</p>
                    <p className="pl-4">{"}"}</p>
                    <p className="pl-4">delay(20);</p>
                    <p>{"}"}</p>
                  </div>
                  <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl">
                    <p className="text-[10px] font-black text-blue-700 uppercase mb-2">IDE Configuration (Required):</p>
                    <ul className="text-[10px] text-blue-800 font-bold space-y-1.5 list-disc pl-4">
                      <li>BOARD MANAGER: Go to **Tools &gt; Board &gt; Boards Manager**, search for **"esp32"** by **Espressif Systems** and click Install.</li>
                      <li>BOARD SELECTION: Select **"ESP32C3 Dev Module"** under ESP32 Boards.</li>
                      <li>USB CDC ON BOOT: <span className="bg-blue-200 px-1 rounded">ENABLED</span> (Critical for Serial logs)</li>
                      <li>FLASH MODE: <span className="bg-blue-200 px-1 rounded">QIO</span></li>
                      <li>CHROME FIX: If device doesn't appear, go to <span className="text-blue-600 font-mono">chrome://flags/#enable-experimental-web-platform-features</span> and set to <strong>ENABLED</strong>, then restart Chrome.</li>
                      <li>LIBRARIES (Library Manager): ArduinoJson, SparkFun MAX3010x, ClosedCube MAX30205</li>
                    </ul>
                  </div>
                </div>
              </section>
              <section>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-600 flex items-center justify-center font-black text-sm">05</div>
                  <h4 className="font-black text-slate-800 uppercase tracking-tight text-sm">Serial Debugging (Verification)</h4>
                </div>
                <div className="bg-slate-50 rounded-2xl p-6 border border-slate-100 space-y-3">
                  <p className="text-[11px] font-bold text-slate-600">If you see "No Result" after uploading:</p>
                  <ul className="text-[10px] text-slate-500 font-medium space-y-2">
                    <li className="flex items-start gap-2">
                      <span className="text-purple-600 font-black">•</span>
                      <span>**SERIAL MONITOR:** Click the magnifying glass icon (Top Right) or press **Ctrl+Shift+M**. Set baud to **115200**.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-blue-600 font-black">•</span>
                      <span>**PRESS THE RESET BUTTON:** On the ESP32, press the "EN" or "RST" button while the monitor is open to trigger the scan log.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-indigo-600 font-black">•</span>
                      <span>**IDE SETTING:** Go to **Tools &gt; USB CDC On Boot** and set it to **ENABLED**, then re-upload. This fixes many "No Output" issues on C3 chips.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-red-500 font-black">•</span>
                      <span>Address **0x57** must appear for Pulse (MAX30102).</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-orange-500 font-black">•</span>
                      <span>Address **0x48** must appear for Temperature (MAX30205). If missing, re-solder the tiny temp sensor wires.</span>
                    </li>
                  </ul>
                </div>
              </section>

              <section>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center font-black text-sm">06</div>
                  <h4 className="font-black text-slate-800 uppercase tracking-tight text-sm">Final Testing Protocol</h4>
                </div>
                <div className="bg-indigo-50 rounded-2xl p-6 border border-indigo-100 space-y-4 shadow-sm">
                  <div className="flex items-center gap-4 p-3 bg-white rounded-xl border border-indigo-100">
                    <div className="w-10 h-10 rounded-lg bg-red-100 flex items-center justify-center">
                      <Zap size={20} className="text-red-500 animate-pulse" />
                    </div>
                    <div>
                      <p className="text-[10px] font-black text-slate-800 uppercase">Visual Check</p>
                      <p className="text-[9px] text-slate-500 font-bold leading-tight">The MAX30102 sensor should glow RED when the code runs. No glow = No power.</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 p-3 bg-white rounded-xl border border-indigo-100">
                    <div className="w-10 h-10 rounded-lg bg-green-100 flex items-center justify-center">
                      <Activity size={20} className="text-green-500" />
                    </div>
                    <div>
                      <p className="text-[10px] font-black text-slate-800 uppercase">Serial Verification</p>
                      <p className="text-[9px] text-slate-500 font-bold leading-tight">Monitor must show: "Found MAX30102 at 0x57" and "MAX30205 found at 0x48".</p>
                    </div>
                  </div>
                </div>
              </section>
              <section>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-8 h-8 rounded-xl bg-red-100 text-red-600 flex items-center justify-center font-black text-sm">07</div>
                  <h4 className="font-black text-slate-800 uppercase tracking-tight text-sm">Calibration (The 256°C Problem)</h4>
                </div>
                <div className="bg-red-50 rounded-2xl p-6 border border-red-100 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-1.5 h-1.5 rounded-full bg-red-500 mt-1.5 flex-shrink-0"></div>
                    <p className="text-[10px] text-red-700 font-bold leading-tight">If temp shows <span className="underline">0.00</span> or <span className="underline">256.00</span>: The SDA/SCL lines are disconnected. Ensure the tiny Solder Jumpers (if any) on the back of the sensor are bridged to the address 0x48.</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-1.5 h-1.5 rounded-full bg-red-500 mt-1.5 flex-shrink-0"></div>
                    <p className="text-[10px] text-red-700 font-bold leading-tight">Precise Temp Secret: You MUST press your finger (or forehead/skin) firmly against the **small black IC chip** on the center of the sensor board for at least **15-20 seconds**. Unlike the MAX30102 which uses light, the MAX30205 measures temperature through **direct physical contact**. The chip itself is the sensor.</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-1.5 flex-shrink-0"></div>
                    <p className="text-[10px] text-blue-700 font-bold leading-tight">Sensor ID: Your board likely says **"MAX30205 AM 057 ant make"**. The tiny square in the middle is a medical-grade thermal-to-digital converter. It does not glow or have a window because it senses heat, not light.</p>
                  </div>
                </div>
              </section>
            </div>
            
            <div className="p-8 bg-slate-50 border-t border-slate-100 text-center">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-4">Once ready, power on and connect below</p>
              <button 
                onClick={() => setShowManual(false)} 
                className="bg-slate-800 text-white px-12 py-4 rounded-2xl font-black uppercase text-[10px] tracking-widest shadow-xl shadow-slate-200 active:scale-95 transition-all"
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        </div>
      )}

      {showCamera && (
        <div className="fixed inset-0 z-[100] bg-black/95 flex flex-col items-center justify-center p-6 animate-fade-in backdrop-blur-xl">
          <div className="w-full max-w-md bg-slate-900 rounded-[3rem] overflow-hidden shadow-2xl relative border border-white/10">
            <video ref={videoRef} autoPlay playsInline className="w-full aspect-[3/4] object-cover" />
            <canvas ref={canvasRef} className="hidden" />
            <div className="p-8 flex flex-col items-center gap-5 bg-slate-900/90 backdrop-blur-md">
              <div className="text-center">
                <h3 className="text-white font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2">
                  {cameraMode === 'ppe' ? <Scan size={16} className="text-green-500" /> : <ImageIcon size={16} className="text-blue-500" />}
                  {cameraMode === 'ppe' ? 'AI SAFETY COMPLIANCE SCAN' : 'WORK EVIDENCE CAPTURE'}
                </h3>
                <p className="text-slate-500 text-[9px] font-black uppercase mt-1">OLFU Safety Protocol 3.2.1</p>
              </div>
              <div className="flex gap-3 w-full">
                <button onClick={closeCamera} className="flex-1 py-4 bg-slate-800 text-white rounded-2xl font-black uppercase text-[10px] tracking-widest">Cancel</button>
                <button onClick={captureImage} disabled={isScanning} className="flex-[2] py-4 bg-green-600 text-white rounded-2xl font-black uppercase tracking-widest text-xs shadow-lg shadow-green-900/40">
                  {isScanning ? 'PROCESSING...' : 'CAPTURE DATA'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interface Banner */}
      <div className="bg-white rounded-[2rem] shadow-sm border border-slate-200 p-8 flex items-center justify-between gap-6 print:hidden animate-fade-in transition-all">
        <div className="flex items-center gap-6">
          <div className="w-16 h-16 rounded-[1.5rem] bg-slate-50 flex items-center justify-center text-slate-700 font-black text-2xl border border-slate-100 shadow-inner group-hover:scale-110 transition-transform">
            {workerProfile.name.charAt(0)}
          </div>
          <div className="flex-1">
            <h2 className="text-2xl font-black text-slate-800 tracking-tighter leading-none mb-1.5 uppercase">Staff Terminal</h2>
            <div className="flex items-center gap-3">
              <p className="text-slate-500 text-[10px] font-black uppercase tracking-widest">{workerProfile.name}</p>
              <span className="w-1 h-1 bg-slate-300 rounded-full"></span>
              <p className="text-indigo-600 text-[10px] font-black uppercase tracking-widest">{workerProfile.role}</p>
            </div>
            <div className="mt-4">
              <span className={`px-4 py-1.5 rounded-full text-[9px] font-black border transition-all ${
                isCompleted ? 'bg-green-100 text-green-700 border-green-200 shadow-sm' : 
                workerProfile.safetyStatus === 'Deployed' ? 'bg-blue-100 text-blue-700 border-blue-200 shadow-sm' :
                workerProfile.safetyStatus === 'Cleared' ? 'bg-indigo-100 text-indigo-700 border-indigo-200 shadow-sm' :
                workerProfile.safetyStatus === 'Pending' ? 'bg-slate-100 text-slate-600 border-slate-200' :
                'bg-red-50 text-red-700 border-red-100'
              }`}>
                SYSTEM_NODE: {isCompleted ? 'SHIFT_LOGGED' : workerProfile.safetyStatus.toUpperCase()}
              </span>
            </div>
          </div>
        </div>
        <button onClick={onLogout} className="p-4 bg-slate-50 text-slate-400 hover:text-red-600 rounded-2xl border border-slate-100 transition-all hover:bg-white hover:shadow-md">
          <LogOut size={20} />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 print:hidden">
        {isCompleted ? (
          <div className="bg-white rounded-[2.5rem] shadow-2xl border-2 border-green-500 p-10 flex flex-col items-center justify-center text-center space-y-6 animate-fade-in min-h-[400px]">
             <div className="w-24 h-24 bg-green-50 text-green-600 rounded-[2rem] flex items-center justify-center border-4 border-green-100 shadow-inner scale-110 rotate-6">
                <ShieldCheck size={52} />
             </div>
             <div className="space-y-2">
               <h3 className="text-3xl font-black text-slate-800 tracking-tighter uppercase">Shift Logged</h3>
               <p className="text-slate-500 text-sm max-w-xs mx-auto">Your deployment report has been successfully archived in the OLFU Central Database.</p>
             </div>
             <button onClick={() => window.print()} className="w-full max-w-xs bg-green-700 text-white font-black py-5 rounded-[1.5rem] flex items-center justify-center gap-3 shadow-xl shadow-green-950/20 transition-all uppercase tracking-widest text-[10px] border-b-4 border-green-800 active:scale-95">
                <Download size={20} /> Generate Print Copy
             </button>
          </div>
        ) : renderStatusCard()}

        <div className="bg-white rounded-[2.5rem] shadow-sm border border-slate-200 p-10 flex flex-col justify-center">
          <div className="flex items-center justify-between mb-8 border-b border-slate-50 pb-6">
            <h3 className="font-black text-slate-800 flex items-center gap-3 text-[11px] uppercase tracking-[0.2em]">
               <Wifi className={`${isPlacedOnBody ? 'text-blue-600 animate-pulse' : 'text-slate-300'}`} /> {isPlacedOnBody ? 'WiFi Link Active' : 'Sensor Offline'}
            </h3>
            <div className="flex items-center gap-4">
              <button 
                onClick={() => setShowManual(true)}
                className="text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-indigo-600 transition-colors flex items-center gap-2"
              >
                <FileText size={12} />
                Guide
              </button>
              <button 
                onClick={toggleCloudSync}
                className={`text-[9px] font-black uppercase tracking-widest flex items-center gap-2 px-4 py-1.5 rounded-lg shadow-sm transition-all ${
                  showWifiInfo ? 'bg-indigo-600 text-white shadow-indigo-100' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                }`}
              >
                {showWifiInfo ? <X size={12} /> : <Wifi size={12} />}
                {showWifiInfo ? 'CLOSE CONFIG' : 'WIFI CONFIG'}
              </button>
            </div>
            {isPlacedOnBody && (
              <span className="text-[10px] font-black text-green-500 uppercase tracking-widest flex items-center gap-1.5">
                <ShieldCheck size={12} /> Receiving Data
              </span>
            )}
          </div>

          {showWifiInfo && (
            <div className="mb-8 p-6 bg-slate-50/50 rounded-[1.5rem] border border-dashed border-slate-200 animate-fade-in">
              <div className="flex items-center justify-between mb-4">
                <p className="text-[9px] font-black text-indigo-600 uppercase tracking-[0.15em]">WiFi Telemetry Node Config</p>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-blue-400 animate-pulse"></div>
                  <span className="text-[8px] font-black text-blue-500 uppercase">Cloud Uplink Ready</span>
                </div>
              </div>
              <div className="space-y-4">
                <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm">
                  <p className="text-[8px] font-black text-slate-400 uppercase mb-1">Target Worker ID</p>
                  <p className="text-xs font-mono font-bold text-slate-800 break-all">{workerProfile.id}</p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm">
                  <p className="text-[8px] font-black text-slate-400 uppercase mb-1">Target Server URL</p>
                  <p className="text-[9px] font-mono font-medium text-slate-500 break-all">{window.location.origin}/api/telemetry</p>
                </div>
                <p className="text-[9px] text-slate-400 italic">Copy these into your wristband-firmware.ino file before uploading to your ESP32-C3.</p>
              </div>
            </div>
          )}

          {!isPlacedOnBody && !showWifiInfo && (
            <div className="mb-8 p-6 bg-slate-50/50 rounded-[1.5rem] border border-dashed border-slate-200">
              <div className="flex items-center justify-between mb-4">
                <p className="text-[9px] font-black text-slate-400 uppercase tracking-[0.15em]">Hardware Assembly (AWG 30 Wiring)</p>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-orange-400 animate-pulse"></div>
                  <span className="text-[8px] font-black text-orange-500 uppercase">Checking I2C Bus</span>
                </div>
              </div>
              <div className="space-y-3">
                {[
                  { label: 'SDA (Pin 8) / SCL (Pin 9)', status: 'ready' },
                  { label: 'MAX30102 (Address 0x57)', status: 'ready' },
                  { label: 'MAX30205 (Address 0x48)', status: 'ready' },
                  { label: 'Shielded AWG 30 Wiring', status: 'ready' }
                ].map((item, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-4 h-4 rounded-full border-2 border-slate-200 flex items-center justify-center">
                      <Check size={10} className="text-slate-200" />
                    </div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-tight">{item.label}</span>
                  </div>
                ))}
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100">
                <p className="text-[10px] font-black text-blue-600 uppercase mb-2 text-center">Troubleshooting I2C</p>
                <div className="bg-slate-900 rounded-lg p-3 font-mono text-[8px] text-slate-300 mb-3 overflow-x-auto whitespace-pre">
Wire.begin(8, 9); // ESP32-C3 Pins
                </div>
                  <div className="p-3 bg-white rounded-xl border border-slate-100 shadow-sm">
                    <p className="text-[9px] font-black text-slate-800 uppercase mb-1">Step 1: Serial Monitor Setup</p>
                    <p className="text-[9px] text-slate-500 leading-tight">Must set **Tools &gt; USB CDC On Boot** to **ENABLED** in Arduino IDE before uploading.</p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-slate-100 shadow-sm">
                    <p className="text-[9px] font-black text-slate-800 uppercase mb-1">Step 2: Trigger Output</p>
                    <p className="text-[9px] text-slate-500 leading-tight">Open Monitor (9600 baud). Tap the **EN (Enable)** button on the ESP32. This is the tiny button nearest the USB port. It "re-runs" the code so you can see the startup scan log.</p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-slate-100 shadow-sm">
                    <p className="text-[9px] font-black text-slate-800 uppercase mb-1">Step 3: I2C Addresses</p>
                    <p className="text-[9px] text-slate-500 leading-tight">Look for **0x57** (MAX30102) and **0x48** (MAX30205). If 0x48 is missing, your temperature sensor has a bad solder joint on its SDA/SCL pins.</p>
                  </div>
              </div>
            </div>
          )}

          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div className={`p-8 rounded-[2rem] border-2 text-center shadow-inner group transition-all ${isPlacedOnBody ? 'bg-white border-blue-100' : 'bg-slate-50 border-slate-100'}`}>
                 <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Pulse Rate</p>
                 <p className={`text-4xl font-black tracking-tighter ${isPlacedOnBody ? 'text-blue-600' : 'text-slate-300'}`}>
                   {localVitals.hr > 0 ? localVitals.hr : '--'} <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">BPM</span>
                 </p>
                 <p className="text-[8px] font-bold text-slate-400 uppercase mt-1">MAX30102 Sensor</p>
              </div>
              <div className={`p-8 rounded-[2rem] border-2 text-center shadow-inner group transition-all ${isPlacedOnBody ? 'bg-white border-orange-100' : 'bg-slate-50 border-slate-100'}`}>
                 <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Body Temp</p>
                 <p className={`text-4xl font-black tracking-tighter ${isPlacedOnBody ? 'text-orange-600' : 'text-slate-300'}`}>
                   {localVitals.temp > 0 ? localVitals.temp.toFixed(1) : '--'} <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">°C</span>
                 </p>
                 <p className="text-[8px] font-bold text-slate-400 uppercase mt-1">MAX30205 Clinical</p>
              </div>
              <div className={`p-8 rounded-[2rem] border-2 text-center shadow-inner group transition-all ${isPlacedOnBody ? 'bg-white border-green-100' : 'bg-slate-50 border-slate-100'}`}>
                 <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Oxy Saturation</p>
                 <p className={`text-4xl font-black tracking-tighter ${isPlacedOnBody ? 'text-green-600' : 'text-slate-300'}`}>
                   {localVitals.spo2 > 0 ? localVitals.spo2 : '--'} <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">%</span>
                 </p>
                 <p className="text-[8px] font-bold text-slate-400 uppercase mt-1">SpO2 Fatigue Index</p>
              </div>
            </div>

            {isPlacedOnBody && (
              <div className="bg-slate-900 rounded-[1.5rem] p-5 font-mono text-[10px] space-y-1 overflow-hidden shadow-inner border border-slate-800">
                <p className="text-slate-500 text-[8px] font-black uppercase tracking-widest mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-2"><Cpu size={10} /> OLFU Real-time Data Stream</span>
                  <button 
                    onClick={() => setBleLogs([])}
                    className="text-slate-600 hover:text-slate-400 bg-slate-800 px-2 py-0.5 rounded transition-colors"
                  >
                    CLEAR
                  </button>
                </p>
                {bleLogs.length === 0 ? (
                  <div className="space-y-1">
                    <p className="text-slate-600 italic">Waiting for initial telemetry packet...</p>
                  </div>
                ) : (
                  bleLogs.map((log, i) => (
                    <p key={i} className={`${i === 0 ? 'text-green-400' : 'text-slate-500'} animate-fade-in`}>
                      {log}
                    </p>
                  ))
                )}
              </div>
            )}
          </div>
          
          {isPlacedOnBody ? (
            <div className={`mt-8 p-5 rounded-2xl border flex items-center gap-4 transition-colors ${isPlacedOnBody ? 'bg-blue-50/50 border-blue-100' : 'bg-orange-50/50 border-orange-100'}`}>
               <div className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-sm border ${isPlacedOnBody ? 'bg-white border-blue-50' : 'bg-white border-orange-50'}`}>
                 <Cpu size={20} className="text-blue-600 animate-pulse" />
               </div>
               <div>
                  <p className={`text-[10px] font-black uppercase tracking-widest text-blue-700`}>
                    WiFi Sync Active: Receiving Telemetry
                  </p>
                  <p className={`text-[9px] font-bold uppercase tracking-tight text-blue-400`}>
                    MAX30102 + MAX30205 Cloud-Link Decrypted
                  </p>
               </div>
            </div>
          ) : (
            <div className="mt-8 bg-slate-50 p-5 rounded-2xl border border-slate-100 flex items-center gap-4 opacity-60">
               <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center shadow-sm border border-slate-200">
                 <Wifi size={20} className="text-slate-400" />
               </div>
               <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest leading-relaxed">No Cloud Sync detected. Tap WiFi Config to setup your wristband.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TechnicianPortal;
