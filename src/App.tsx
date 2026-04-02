import { useState, useEffect } from 'react';
import { FileText, Plus, LogOut, Loader2, Trash2, Menu } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { format } from 'date-fns';

interface User {
  name: string;
  email: string;
  picture: string;
}

interface DriveFile {
  id: string;
  name: string;
  modifiedTime: string;
}

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [activeFileContent, setActiveFileContent] = useState<string>('');
  const [activeFileName, setActiveFileName] = useState<string>('');
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  useEffect(() => {
    checkAuthStatus();

    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) {
        return;
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        checkAuthStatus();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      fetchFiles();
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (activeFileId) {
      fetchFileContent(activeFileId);
    } else {
      setActiveFileContent('');
      setActiveFileName('');
    }
  }, [activeFileId]);

  // Auto-save debounce
  useEffect(() => {
    if (!activeFileId || !isAuthenticated) return;
    
    const timer = setTimeout(() => {
      saveFile(activeFileId, activeFileName, activeFileContent);
    }, 1000);

    return () => clearTimeout(timer);
  }, [activeFileContent, activeFileName]);

  const checkAuthStatus = async () => {
    try {
      const res = await fetch('/api/auth/status');
      const data = await res.json();
      setIsAuthenticated(data.authenticated);
      if (data.authenticated) {
        setUser(data.user);
      } else {
        setUser(null);
      }
    } catch (error) {
      console.error('Failed to check auth status', error);
      setIsAuthenticated(false);
    }
  };

  const handleLogin = async () => {
    try {
      const res = await fetch('/api/auth/url');
      const { url } = await res.json();
      const authWindow = window.open(url, 'oauth_popup', 'width=600,height=700');
      if (!authWindow) {
        alert('Please allow popups for this site to connect your account.');
      }
    } catch (error) {
      console.error('Failed to get auth URL', error);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      setIsAuthenticated(false);
      setUser(null);
      setFiles([]);
      setActiveFileId(null);
    } catch (error) {
      console.error('Failed to logout', error);
    }
  };

  const fetchFiles = async () => {
    setIsLoadingFiles(true);
    try {
      const res = await fetch('/api/drive/files');
      if (res.ok) {
        const data = await res.json();
        setFiles(data.files);
      }
    } catch (error) {
      console.error('Failed to fetch files', error);
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const fetchFileContent = async (id: string) => {
    try {
      const res = await fetch(`/api/drive/files/${id}`);
      if (res.ok) {
        const data = await res.json();
        setActiveFileName(data.file.name);
        setActiveFileContent(data.content);
      }
    } catch (error) {
      console.error('Failed to fetch file content', error);
    }
  };

  const createNewFile = async () => {
    setIsSaving(true);
    try {
      const res = await fetch('/api/drive/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Untitled', content: '# Untitled\\n' }),
      });
      if (res.ok) {
        const data = await res.json();
        setFiles([data.file, ...files]);
        setActiveFileId(data.file.id);
      }
    } catch (error) {
      console.error('Failed to create file', error);
    } finally {
      setIsSaving(false);
    }
  };

  const saveFile = async (id: string, name: string, content: string) => {
    setIsSaving(true);
    try {
      const res = await fetch(`/api/drive/files/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, content }),
      });
      if (res.ok) {
        const data = await res.json();
        setFiles(files.map(f => f.id === id ? data.file : f));
      }
    } catch (error) {
      console.error('Failed to save file', error);
    } finally {
      setIsSaving(false);
    }
  };

  const deleteFile = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Are you sure you want to delete this file?')) return;
    
    try {
      const res = await fetch(`/api/drive/files/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setFiles(files.filter(f => f.id !== id));
        if (activeFileId === id) {
          setActiveFileId(null);
        }
      }
    } catch (error) {
      console.error('Failed to delete file', error);
    }
  };

  if (isAuthenticated === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-8 h-8 animate-spin text-gray-400" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 p-4">
        <div className="max-w-md w-full bg-white p-8 rounded-2xl shadow-sm border border-gray-100 text-center">
          <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <FileText className="w-8 h-8 text-blue-600" />
          </div>
          <h1 className="text-2xl font-semibold text-gray-900 mb-2">Notion Clone</h1>
          <p className="text-gray-500 mb-8">Connect your Google Drive to start creating and organizing your notes.</p>
          <button
            onClick={handleLogin}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-3 px-4 rounded-xl transition-colors flex items-center justify-center gap-2"
          >
            Connect Google Drive
          </button>
          <p className="mt-6 text-xs text-gray-400">
            This app requests access to create and manage files it creates in your Google Drive.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-white text-gray-900 font-sans overflow-hidden">
      {/* Sidebar */}
      <div 
        className={`${isSidebarOpen ? 'w-64' : 'w-0'} flex-shrink-0 bg-gray-50 border-r border-gray-200 flex flex-col transition-all duration-300 overflow-hidden`}
      >
        <div className="p-4 flex items-center gap-3 border-b border-gray-200">
          {user?.picture ? (
            <img src={user.picture} alt="Profile" className="w-8 h-8 rounded-full" referrerPolicy="no-referrer" />
          ) : (
            <div className="w-8 h-8 bg-gray-200 rounded-full flex items-center justify-center">
              <span className="text-sm font-medium text-gray-600">{user?.name?.[0] || 'U'}</span>
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-900 truncate">{user?.name}'s Notion</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-2">
          <div className="px-3 pb-2">
            <button 
              onClick={createNewFile}
              disabled={isSaving}
              className="w-full flex items-center gap-2 px-2 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-200 rounded-md transition-colors disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              New Page
            </button>
          </div>

          <div className="px-3">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2 px-2">Private</p>
            {isLoadingFiles ? (
              <div className="flex justify-center py-4">
                <Loader2 className="w-4 h-4 animate-spin text-gray-400" />
              </div>
            ) : files.length === 0 ? (
              <p className="text-sm text-gray-500 px-2 py-1">No pages yet</p>
            ) : (
              <div className="space-y-0.5">
                {files.map(file => (
                  <div
                    key={file.id}
                    onClick={() => setActiveFileId(file.id)}
                    className={`group flex items-center justify-between px-2 py-1.5 text-sm rounded-md cursor-pointer transition-colors ${activeFileId === file.id ? 'bg-gray-200 text-gray-900 font-medium' : 'text-gray-600 hover:bg-gray-100'}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 flex-shrink-0 text-gray-400" />
                      <span className="truncate">{file.name || 'Untitled'}</span>
                    </div>
                    <button 
                      onClick={(e) => deleteFile(file.id, e)}
                      className="opacity-0 group-hover:opacity-100 p-1 hover:bg-gray-300 rounded text-gray-500 transition-all"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="p-3 border-t border-gray-200">
          <button 
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-2 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-200 rounded-md transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Log out
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 bg-white">
        {/* Topbar */}
        <div className="h-12 flex items-center px-4 gap-2 border-b border-gray-100">
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-1.5 hover:bg-gray-100 rounded-md text-gray-500 transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>
          
          {activeFileId && (
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <span>/</span>
              <input 
                type="text"
                value={activeFileName}
                onChange={(e) => setActiveFileName(e.target.value)}
                className="bg-transparent border-none focus:outline-none focus:ring-0 text-gray-900 font-medium placeholder-gray-300 min-w-[100px]"
                placeholder="Untitled"
              />
              {isSaving && <Loader2 className="w-3 h-3 animate-spin text-gray-400" />}
            </div>
          )}
        </div>

        {/* Editor Area */}
        <div className="flex-1 overflow-y-auto">
          {activeFileId ? (
            <div className="max-w-4xl mx-auto px-8 py-12 flex flex-col h-full">
              <input
                type="text"
                value={activeFileName}
                onChange={(e) => setActiveFileName(e.target.value)}
                className="text-4xl font-bold text-gray-900 border-none focus:outline-none focus:ring-0 mb-8 bg-transparent placeholder-gray-200"
                placeholder="Untitled"
              />
              
              <div className="flex-1 flex gap-8">
                {/* Raw Markdown Editor */}
                <textarea
                  value={activeFileContent}
                  onChange={(e) => setActiveFileContent(e.target.value)}
                  className="flex-1 resize-none border-none focus:outline-none focus:ring-0 text-gray-700 text-base leading-relaxed bg-transparent font-mono"
                  placeholder="Start typing..."
                />
                
                {/* Markdown Preview */}
                <div className="flex-1 prose prose-gray max-w-none border-l border-gray-100 pl-8 hidden md:block">
                  <ReactMarkdown>{activeFileContent}</ReactMarkdown>
                </div>
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-gray-400">
              <FileText className="w-12 h-12 mb-4 text-gray-200" />
              <p>Select a page or create a new one</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
