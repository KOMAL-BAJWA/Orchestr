import React, { useState } from 'react';
import axios from 'axios';

export default function JudgesTab() {
  const [isFocused, setIsFocused] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isAssigning, setIsAssigning] = useState(false);
  const [isSendingLinks, setIsSendingLinks] = useState(false);
  const [sendLinksMessage, setSendLinksMessage] = useState(null);

  const API_URL = import.meta.env.VITE_JUDGE_API_URL || "http://localhost:8001";

  const [judges, setJudges] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchJudges = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API_URL}/api/admin/judges`);
      const fetchedJudges = res.data.judges || [];
      const mapped = fetchedJudges.map(j => ({
        ...j,
        teamsCount: j.assignedTeamsCount || 0,
        role: "Judge",
        roleColor: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
        title: "Hackathon Judge",
        tags: ["Evaluation"],
        progress: j.tokenUsed ? 100 : 0,
        strokeOffset: j.tokenUsed ? 0 : 125.6,
        img: `https://ui-avatars.com/api/?name=${j.name.replace(" ", "+")}&background=random`
      }));
      setJudges(mapped);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    fetchJudges();
  }, [API_URL]);

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);

    setIsUploading(true);
    try {
      const response = await axios.post(`${API_URL}/api/admin/upload-judges`, formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      alert(response.data.message || "Judges uploaded successfully!");
      await fetchJudges();
    } catch (err) {
      console.error(err);
      alert("Failed to upload judges CSV.");
    } finally {
      setIsUploading(false);
      e.target.value = null; // Reset input
    }
  };

  const handleAssignRoundRobin = async () => {
    setIsAssigning(true);
    try {
      const response = await axios.post(`${API_URL}/api/admin/assign-round-robin`);
      alert(response.data.message || "Teams assigned to judges!");
      await fetchJudges();
    } catch (err) {
      console.error(err);
      alert("Failed to assign teams. " + (err.response?.data?.detail || err.message));
    } finally {
      setIsAssigning(false);
    }
  };

  const handleSendJudgeLinks = async () => {
    setIsSendingLinks(true);
    setSendLinksMessage(null);
    try {
      const res = await fetch(`${API_URL}/api/admin/send-judge-links`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSendLinksMessage({ type: 'success', text: `Magic links sent to ${data.linksSent || data.sentCount} judges` });
        console.group('Mock Magic Links Generated');
        data.links.forEach(link => {
          console.log(`To: ${link.email}\nLink: ${link.magicLink}`);
        });
        console.groupEnd();
      } else {
        setSendLinksMessage({ type: 'error', text: data.detail || data.message || 'Failed to send links' });
      }
    } catch (error) {
      setSendLinksMessage({ type: 'error', text: 'Network error. Could not send links.' });
    }
    setIsSendingLinks(false);
    setTimeout(() => setSendLinksMessage(null), 5000);
  };

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto text-stone-800 dark:text-stone-200">
      
      {/* 1. Header Toolbar Controls Component */}
      <section className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-stone-200/60 dark:border-stone-800/60 pb-4">
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 material-symbols-outlined text-stone-400 text-[20px]">
            search
          </span>
          <input 
            type="text" 
            placeholder="Search judges..." 
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            className={`bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-full pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-stone-900 dark:focus:ring-white transition-all duration-300 ${
              isFocused ? 'w-80' : 'w-64'
            }`}
          />
        </div>
        <div className="flex items-center gap-2">
          {sendLinksMessage && (
            <span className={`text-sm font-semibold ${sendLinksMessage.type === 'success' ? 'text-emerald-600' : 'text-red-600'}`}>
              {sendLinksMessage.text}
            </span>
          )}
          <button 
            onClick={handleSendJudgeLinks} 
            disabled={isSendingLinks}
            className="bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-900 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-all disabled:opacity-50"
          >
            {isSendingLinks ? (
              <span className="material-symbols-outlined animate-spin text-[18px]">sync</span>
            ) : (
              <span className="material-symbols-outlined text-[18px]">send</span>
            )}
            {isSendingLinks ? 'Sending...' : 'Send judge links'}
          </button>
        </div>
      </section>

      {/* 2. Hero & Stat Indicators Bento Section */}
      <section className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="col-span-1 md:col-span-2 bg-stone-900 dark:bg-stone-950 p-6 rounded-2xl flex flex-col justify-between overflow-hidden relative group text-white">
          <div className="z-10 space-y-2">
            <h2 className="text-3xl font-bold tracking-tight">Judging Panel</h2>
            <p className="text-sm text-stone-400 max-w-sm leading-relaxed">
              Oversee evaluator assignments and track score sheet completion progress across all active hackathon tracks.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-3 z-10">
            <button 
              onClick={handleAssignRoundRobin}
              disabled={isAssigning}
              className="bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-900 px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">group_work</span>
              {isAssigning ? "Assigning..." : "Assign Teams Round Robin"}
            </button>
            <button className="bg-stone-800 hover:bg-stone-700 text-stone-200 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all">
              Export Report
            </button>
          </div>
          <div className="absolute -right-8 -bottom-8 w-48 h-48 bg-white/5 rounded-full blur-3xl group-hover:bg-white/10 transition-all duration-700"></div>
        </div>

        <div className="bg-white dark:bg-stone-900 p-6 rounded-2xl border border-stone-200/60 dark:border-stone-800/80 flex flex-col justify-center space-y-2">
          <span className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Active Judges</span>
          <div className="flex items-end gap-2">
            <span className="text-4xl font-bold tracking-tight text-stone-900 dark:text-white">{judges.length}</span>
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mb-1">Total Assigned</span>
          </div>
          <div className="w-full bg-stone-100 dark:bg-stone-800 h-1.5 rounded-full mt-2">
            <div className="bg-stone-900 dark:bg-white h-1.5 rounded-full w-3/4"></div>
          </div>
        </div>

        <div className="bg-white dark:bg-stone-900 p-6 rounded-2xl border border-stone-200/60 dark:border-stone-800/80 flex flex-col justify-center space-y-2">
          <span className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Evaluation Progress</span>
          <div className="flex items-end gap-2">
            <span className="text-4xl font-bold tracking-tight text-stone-900 dark:text-white">68%</span>
            <span className="text-xs text-stone-400 mb-1">Avg. completion</span>
          </div>
          <div className="w-full bg-stone-100 dark:bg-stone-800 h-1.5 rounded-full mt-2">
            <div className="bg-emerald-600 dark:bg-emerald-500 h-1.5 rounded-full w-[68%]"></div>
          </div>
        </div>
      </section>

      {/* 3. Main Operational Board Grid Workspace */}
      <section className="grid grid-cols-12 gap-4">
        
        {/* Left Side: Roster Renders */}
        <div className="col-span-12 lg:col-span-8 space-y-4">
          <div className="flex justify-between items-center px-1">
            <h3 className="text-lg font-bold text-stone-900 dark:text-white">Expert Roster</h3>
            <div className="flex gap-2">
              <button className="flex items-center gap-1 text-xs font-bold text-stone-600 dark:text-stone-300 px-3 py-1.5 border border-stone-200 dark:border-stone-800 rounded-xl hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors">
                <span className="material-symbols-outlined text-[16px]">filter_list</span>
                Filter
              </button>
              <button className="flex items-center gap-1 text-xs font-bold text-stone-600 dark:text-stone-300 px-3 py-1.5 border border-stone-200 dark:border-stone-800 rounded-xl hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors">
                <span className="material-symbols-outlined text-[16px]">sort</span>
                Sort
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {judges.map((judge, idx) => (
              <div 
                key={idx} 
                className="bg-white dark:bg-stone-900 p-5 rounded-2xl border border-stone-200/60 dark:border-stone-800/80 hover:shadow-md transition-all duration-300 flex flex-col md:flex-row gap-6 items-start md:items-center transform hover:-translate-y-1"
              >
                <img 
                  alt={judge.name} 
                  className="w-14 h-14 rounded-full object-cover border-2 border-stone-100 dark:border-stone-800 bg-stone-100" 
                  src={judge.img}
                />
                <div className="flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-base font-bold text-stone-900 dark:text-white">{judge.name}</h4>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase ${judge.roleColor}`}>
                      {judge.role}
                    </span>
                  </div>
                  <p className="text-sm text-stone-500 dark:text-stone-400">{judge.title}</p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {judge.tags.map((tag, tIdx) => (
                      <span key={tIdx} className="bg-stone-100 dark:bg-stone-800/80 px-2 py-0.5 rounded text-xs font-medium text-stone-600 dark:text-stone-300">
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-8 pr-2 w-full md:w-auto justify-between md:justify-end border-t md:border-t-0 border-stone-100 dark:border-stone-800/40 pt-3 md:pt-0">
                  <div className="text-center min-w-[50px]">
                    <span className="block text-xl font-bold text-stone-900 dark:text-white">{judge.teamsCount}</span>
                    <span className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider">Teams</span>
                  </div>
                  <div className="text-center flex flex-col items-center">
                    <div className="relative w-11 h-11 flex items-center justify-center">
                      <svg className="w-full h-full -rotate-90">
                        <circle className="text-stone-100 dark:text-stone-800" cx="22" cy="22" fill="transparent" r="18" stroke="currentColor" strokeWidth="3.5"></circle>
                        <circle className="text-stone-900 dark:text-white" cx="22" cy="22" fill="transparent" r="18" stroke="currentColor" strokeDasharray="113.1" strokeDashoffset={113.1 * (1 - judge.progress / 100)} strokeWidth="3.5" strokeLinecap="round"></circle>
                      </svg>
                      <span className="absolute text-[10px] font-bold text-stone-800 dark:text-stone-200">{judge.progress}%</span>
                    </div>
                    <span className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mt-1">Progress</span>
                  </div>
                  <button className="material-symbols-outlined text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 p-1.5 rounded-full hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors hidden md:block">
                    more_vert
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Side: Invite Action & Availability Blocks */}
        <div className="col-span-12 lg:col-span-4 space-y-4">
          
          {/* Upload CSV Section */}
          <section className="bg-stone-950 p-6 rounded-2xl text-white shadow-sm space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white">Bulk Upload Judges</h3>
              <p className="text-xs text-stone-400 leading-normal">Upload a CSV file containing 'Name' and 'Email' columns to import multiple judges.</p>
            </div>
            
            <div className="pt-2">
              <label 
                className={`w-full border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center gap-3 transition-colors ${isUploading ? 'border-stone-600 bg-stone-900 cursor-not-allowed' : 'border-stone-700 hover:border-stone-500 hover:bg-stone-900 cursor-pointer'}`}
              >
                <span className="material-symbols-outlined text-[32px] text-stone-400">upload_file</span>
                <span className="text-sm font-semibold text-stone-300">
                  {isUploading ? "Uploading..." : "Click to select CSV"}
                </span>
                <input 
                  type="file" 
                  accept=".csv" 
                  className="hidden" 
                  onChange={handleFileUpload} 
                  disabled={isUploading}
                />
              </label>
            </div>
          </section>

          {/* Availability Summary Chart */}
          <section className="bg-white dark:bg-stone-900 p-6 rounded-2xl border border-stone-200/60 dark:border-stone-800/80 space-y-4">
            <h3 className="text-sm font-bold text-stone-900 dark:text-white uppercase tracking-wide">Availability Heatmap</h3>
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-semibold text-stone-500">
                <span>Saturday (Final Pitch)</span>
                <span className="font-bold text-red-600 dark:text-red-400">High Load</span>
              </div>
              <div className="flex gap-1 h-2.5">
                <div className="flex-1 bg-stone-900 dark:bg-white rounded-full"></div>
                <div className="flex-1 bg-stone-900 dark:bg-white rounded-full"></div>
                <div className="flex-1 bg-stone-900 dark:bg-white rounded-full"></div>
                <div className="flex-1 bg-stone-900 dark:bg-white rounded-full"></div>
                <div className="flex-1 bg-stone-300 dark:bg-stone-700 rounded-full"></div>
                <div className="flex-1 bg-stone-100 dark:bg-stone-800 rounded-full"></div>
              </div>
            </div>
            
            <div className="pt-3 space-y-2.5 border-t border-stone-100 dark:border-stone-800/60 text-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-stone-900 dark:bg-white"></div>
                  <span className="text-xs font-medium text-stone-500">Assigned</span>
                </div>
                <span className="text-xs font-bold text-stone-900 dark:text-white">82%</span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-stone-300 dark:bg-stone-700"></div>
                  <span className="text-xs font-medium text-stone-500">Available Slots</span>
                </div>
                <span className="text-xs font-bold text-stone-900 dark:text-white">18%</span>
              </div>
            </div>
            <button className="w-full mt-4 pt-3 text-xs font-bold text-stone-900 dark:text-white border-t border-stone-100 dark:border-stone-800/60 hover:opacity-80 transition-opacity text-center block">
              Manage Shifts
            </button>
          </section>

        </div>
      </section>

      {/* Contextual Fixed FAB */}
      <button className="fixed bottom-6 right-6 w-12 h-12 bg-stone-900 dark:bg-white text-white dark:text-stone-900 rounded-full shadow-xl flex items-center justify-center transition-transform hover:scale-110 active:scale-95 z-50">
        <span className="material-symbols-outlined text-[22px]">chat_bubble</span>
      </button>
    </div>
  );
}