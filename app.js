require("dotenv").config();
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const rootDir = require('./utils/path');
const Property = require('./model/properties');
const userRouter = require('./routes/userRoute');
const hostRouter = require('./routes/hostRoute');
const authRouter = require('./routes/authRoute');
const adminRouter = require('./routes/adminRoute');
const errorcontroller = require('./controllers/errorcontroller');
const authcontroller = require('./controllers/authcontroller');

const app = express();

// Trust reverse proxy for deployment on Render, Vercel, etc.
app.set('trust proxy', 1);

app.set('view engine', 'ejs');
app.set('views', 'views');

const getSiteUrl = (req) => {
  const configured = (process.env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const host = req.get('host');
  if (!host) return '';
  const proto = req.headers['x-forwarded-proto']
    ? String(req.headers['x-forwarded-proto']).split(',')[0].trim()
    : req.protocol;
  return `${proto}://${host}`;
};

const escapeXml = (str) => String(str)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

app.use(express.static(path.join(rootDir, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Attach canonical SEO URLs for every rendered page
app.use((req, res, next) => {
  const siteUrl = getSiteUrl(req);
  const cleanPath = req.path === '/' ? '/' : req.path.replace(/\/+$/, '');
  res.locals.siteUrl = siteUrl;
  res.locals.canonicalUrl = siteUrl ? `${siteUrl}${cleanPath === '/' ? '/' : cleanPath}` : '';
  next();
});

// Dynamic robots.txt for search engines
app.get('/robots.txt', (req, res) => {
  const siteUrl = getSiteUrl(req);
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /host',
    'Disallow: /messages',
    'Disallow: /bookings',
    'Disallow: /favourites',
    'Disallow: /wishlist',
    'Disallow: /book',
    'Disallow: /search',
    '',
    ...(siteUrl ? [`Sitemap: ${siteUrl}/sitemap.xml`] : [])
  ];
  res.type('text/plain').send(lines.join('\n') + '\n');
});

// Dynamic XML sitemap listing public pages and active homes
app.get('/sitemap.xml', async (req, res) => {
  const siteUrl = getSiteUrl(req);
  const staticPaths = ['/', '/login', '/signup'];
  let propertyPaths = [];

  try {
    const [properties] = await Property.fetchListings();
    if (Array.isArray(properties)) {
      propertyPaths = properties
        .filter((home) => home && home.property_id)
        .map((home) => `/homedetails/${encodeURIComponent(home.property_id)}`);
    }
  } catch (err) {
    // Gracefully emit core sitemap entries if DB is temporarily unavailable
  }

  const urls = [...staticPaths, ...propertyPaths].map((p) => {
    const loc = escapeXml(`${siteUrl}${p}`);
    const priority = p === '/' ? '1.0' : (p.startsWith('/homedetails/') ? '0.8' : '0.5');
    const changefreq = p === '/' ? 'daily' : (p.startsWith('/homedetails/') ? 'weekly' : 'monthly');
    return `  <url>\n    <loc>${loc}</loc>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
  });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  res.type('application/xml').send(xml);
});

app.use(authcontroller.verifyToken);

app.use(authRouter);
app.use('/', userRouter);
app.use('/host', hostRouter);
app.use('/admin', adminRouter);

// 404 Not Found handler
app.use(errorcontroller.error);

// Central error handler
app.use(errorcontroller.serverError);

const port = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(port, () => {
    console.log(`server is running on port ${port}`);
  });
}

module.exports = app;
