import express from 'express';
import session from 'express-session';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { google } from 'googleapis';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { v4 as uuidv4 } from 'uuid';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(cookieParser());
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'fallback-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: true,
      sameSite: 'none',
      httpOnly: true,
      maxAge: 1000 * 60 * 60 * 24 * 7, // 1 week
    },
  })
);

// Define session type
declare module 'express-session' {
  interface SessionData {
    tokens?: any;
    userId?: string;
  }
}

const getRedirectUri = () => {
  const appUrl = process.env.APP_URL;
  if (!appUrl) {
    console.warn('APP_URL is not set. Using localhost fallback.');
    return 'http://localhost:3000/auth/callback';
  }
  return `${appUrl}/auth/callback`;
};

const getOAuth2Client = () => {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    getRedirectUri()
  );
};

// --- API Routes ---

// 1. Get OAuth URL
app.get('/api/auth/url', (req, res) => {
  const oauth2Client = getOAuth2Client();
  const scopes = [
    'https://www.googleapis.com/auth/drive.file', // Only files created or opened by the app
    'https://www.googleapis.com/auth/userinfo.profile',
    'https://www.googleapis.com/auth/userinfo.email',
  ];

  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: scopes,
    prompt: 'consent',
  });

  res.json({ url });
});

// 2. OAuth Callback
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const { code } = req.query;
  if (!code || typeof code !== 'string') {
    return res.status(400).send('Missing code');
  }

  try {
    const oauth2Client = getOAuth2Client();
    const { tokens } = await oauth2Client.getToken(code);
    req.session.tokens = tokens;
    
    // Get user info
    oauth2Client.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const userInfo = await oauth2.userinfo.get();
    req.session.userId = userInfo.data.id || uuidv4();

    res.send(`
      <html>
        <body>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS' }, '*');
              window.close();
            } else {
              window.location.href = '/';
            }
          </script>
          <p>Authentication successful. This window should close automatically.</p>
        </body>
      </html>
    `);
  } catch (error) {
    console.error('Error exchanging code:', error);
    res.status(500).send('Authentication failed');
  }
});

// 3. Auth Status
app.get('/api/auth/status', async (req, res) => {
  if (!req.session.tokens) {
    return res.json({ authenticated: false });
  }

  try {
    const oauth2Client = getOAuth2Client();
    oauth2Client.setCredentials(req.session.tokens);
    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const userInfo = await oauth2.userinfo.get();
    
    res.json({ 
      authenticated: true, 
      user: {
        name: userInfo.data.name,
        email: userInfo.data.email,
        picture: userInfo.data.picture
      }
    });
  } catch (error) {
    console.error('Error checking auth status:', error);
    // Token might be expired/invalid
    req.session.destroy(() => {});
    res.json({ authenticated: false });
  }
});

// 4. Logout
app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ success: true });
  });
});

// --- Drive API Routes ---

// Middleware to check auth and attach drive client
const requireAuth = (req: any, res: any, next: any) => {
  if (!req.session.tokens) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const oauth2Client = getOAuth2Client();
  oauth2Client.setCredentials(req.session.tokens);
  req.drive = google.drive({ version: 'v3', auth: oauth2Client });
  next();
};

// List files (pages)
app.get('/api/drive/files', requireAuth, async (req: any, res) => {
  try {
    const response = await req.drive.files.list({
      q: "mimeType='text/markdown' and trashed=false",
      fields: 'files(id, name, modifiedTime)',
      orderBy: 'modifiedTime desc',
    });
    res.json({ files: response.data.files || [] });
  } catch (error) {
    console.error('Error listing files:', error);
    res.status(500).json({ error: 'Failed to list files' });
  }
});

// Create a new file
app.post('/api/drive/files', requireAuth, async (req: any, res) => {
  const { name, content } = req.body;
  try {
    const fileMetadata = {
      name: name || 'Untitled',
      mimeType: 'text/markdown',
    };
    const media = {
      mimeType: 'text/markdown',
      body: content || '',
    };
    const response = await req.drive.files.create({
      requestBody: fileMetadata,
      media: media,
      fields: 'id, name, modifiedTime',
    });
    res.json({ file: response.data });
  } catch (error) {
    console.error('Error creating file:', error);
    res.status(500).json({ error: 'Failed to create file' });
  }
});

// Get file content
app.get('/api/drive/files/:id', requireAuth, async (req: any, res) => {
  const { id } = req.params;
  try {
    // Get metadata
    const metadata = await req.drive.files.get({
      fileId: id,
      fields: 'id, name, modifiedTime',
    });
    
    // Get content
    const contentResponse = await req.drive.files.get({
      fileId: id,
      alt: 'media',
    }, { responseType: 'text' });

    res.json({ 
      file: metadata.data, 
      content: contentResponse.data 
    });
  } catch (error) {
    console.error('Error getting file:', error);
    res.status(500).json({ error: 'Failed to get file' });
  }
});

// Update file
app.put('/api/drive/files/:id', requireAuth, async (req: any, res) => {
  const { id } = req.params;
  const { name, content } = req.body;
  try {
    const fileMetadata: any = {};
    if (name) fileMetadata.name = name;

    const media = content !== undefined ? {
      mimeType: 'text/markdown',
      body: content,
    } : undefined;

    const response = await req.drive.files.update({
      fileId: id,
      requestBody: fileMetadata,
      media: media,
      fields: 'id, name, modifiedTime',
    });
    res.json({ file: response.data });
  } catch (error) {
    console.error('Error updating file:', error);
    res.status(500).json({ error: 'Failed to update file' });
  }
});

// Delete file
app.delete('/api/drive/files/:id', requireAuth, async (req: any, res) => {
  const { id } = req.params;
  try {
    await req.drive.files.update({
      fileId: id,
      requestBody: { trashed: true }
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting file:', error);
    res.status(500).json({ error: 'Failed to delete file' });
  }
});


async function startServer() {
  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
