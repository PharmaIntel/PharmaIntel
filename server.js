const express = require('express');
const cors = require('cors');
const Parser = require('rss-parser');
const axios = require('axios');
const cheerio = require('cheerio');
const path = require('path');

const app = express();
const parser = new Parser();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// In-memory storage for sources and keywords
let sources = [
    { id: 1, name: 'Reuters Pharma', url: 'https://www.reuters.com/health/', type: 'website', color: '#FF6B35', active: true },
    { id: 2, name: 'BioPharma Dive', url: 'https://www.biopharmadive.com/news/', type: 'website', color: '#00A86B', active: true },
    { id: 3, name: 'STAT News', url: 'https://www.statnews.com/', type: 'website', color: '#4A90E2', active: true },
    { id: 4, name: 'FiercePharma', url: 'https://www.fiercepharma.com/', type: 'website', color: '#EA4335', active: true },
];

let keywords = [
    { id: 1, keyword: 'commercialization strategy', category: 'commercialization' },
    { id: 2, keyword: 'licensing deal', category: 'licensing' },
    { id: 3, keyword: 'market access', category: 'commercialization' },
    { id: 4, keyword: 'partnership', category: 'licensing' },
    { id: 5, keyword: 'FDA approval', category: 'regulatory' },
    { id: 6, keyword: 'reimbursement', category: 'commercialization' },
    { id: 7, keyword: 'IP protection', category: 'licensing' },
    { id: 8, keyword: 'pricing strategy', category: 'commercialization' },
];

// Fetch news from all sources
async function fetchNewsFromSources() {
    const allNews = [];
    const activeSources = sources.filter(s => s.active);

    for (const source of activeSources) {
        try {
            if (source.url.includes('rss') || source.url.endsWith('.xml')) {
                // Parse RSS feed
                const feed = await parser.parseURL(source.url);
                const items = feed.items.slice(0, 10); // Limit to 10 items per source

                items.forEach((item, index) => {
                    const article = {
                        id: `${source.id}-${index}`,
                        title: item.title || 'Untitled',
                        summary: item.content || item.contentSnippet || item.description || '',
                        source: source.name,
                        url: item.link || '#',
                        timestamp: new Date(item.pubDate || Date.now()),
                        impact: getImpactLevel(item.title + ' ' + (item.description || '')),
                        category: categorizeArticle(item.title + ' ' + (item.description || '')),
                    };
                    allNews.push(article);
                });
            } else {
                // Scrape website for latest articles
                const articles = await scrapeWebsite(source);
                allNews.push(...articles);
            }
        } catch (error) {
            console.error(`Error fetching from ${source.name}:`, error.message);
        }
    }

    // Sort by timestamp (newest first)
    return allNews.sort((a, b) => b.timestamp - a.timestamp);
}

// Simple web scraper for website sources
async function scrapeWebsite(source) {
    try {
        const response = await axios.get(source.url, {
            timeout: 10000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });

        const $ = cheerio.load(response.data);
        const articles = [];

        // Generic selectors that work for many news sites
        const articleSelectors = [
            'article',
            '[data-article-id]',
            '.article',
            '.news-item',
            '.post',
            'h2, h3',
        ];

        let count = 0;
        for (const selector of articleSelectors) {
            if (count >= 8) break;

            $(selector).each((i, el) => {
                if (count >= 8) return;

                const titleEl = $(el).find('h2, h3, a').first();
                const descEl = $(el).find('p').first();
                const linkEl = $(el).find('a').first();

                if (titleEl.text().length > 10) {
                    articles.push({
                        id: `${source.id}-${Date.now()}-${i}`,
                        title: titleEl.text().trim(),
                        summary: descEl.text().trim().substring(0, 200) || 'Article summary not available',
                        source: source.name,
                        url: linkEl.attr('href') || source.url,
                        timestamp: new Date(),
                        impact: getImpactLevel(titleEl.text()),
                        category: categorizeArticle(titleEl.text()),
                    });
                    count++;
                }
            });

            if (articles.length > 0) break;
        }

        return articles.slice(0, 8);
    } catch (error) {
        console.error(`Error scraping ${source.url}:`, error.message);
        return [];
    }
}

// Categorize article based on keywords
function categorizeArticle(text) {
    const lowerText = text.toLowerCase();
    const categories = {
        oncology: ['oncology', 'cancer', 'tumor', 'chemotherapy', 'immunotherapy'],
        'rare-disease': ['rare disease', 'orphan', 'genetic disorder'],
        regulatory: ['FDA', 'EMA', 'approval', 'clearance', 'AMNOG', 'reimbursement'],
        deals: ['acquisition', 'merger', 'deal', 'partnership', 'collaboration', 'licensing'],
        clinical: ['clinical trial', 'phase', 'endpoint', 'efficacy', 'safety', 'patient'],
        commercialization: ['market', 'launch', 'commercialization', 'pricing', 'access'],
        licensing: ['license', 'ip', 'patent', 'intellectual property'],
    };

    for (const [category, keywords] of Object.entries(categories)) {
        if (keywords.some(kw => lowerText.includes(kw))) {
            return category;
        }
    }

    return 'deals'; // Default category
}

// Determine impact level based on keyword strength
function getImpactLevel(text) {
    const lowerText = text.toLowerCase();
    const highImpactKeywords = [
        'FDA approval', 'breakthrough', 'phase 3', 'commercial', 'acquisition', 
        'IPO', 'merger', 'collaboration', 'major', 'significant'
    ];
    const mediumImpactKeywords = [
        'phase 2', 'trial', 'data', 'study', 'announcement', 'news', 'update'
    ];

    if (highImpactKeywords.some(kw => lowerText.includes(kw.toLowerCase()))) {
        return 'high';
    }
    if (mediumImpactKeywords.some(kw => lowerText.includes(kw.toLowerCase()))) {
        return 'medium';
    }
    return 'low';
}

// Routes

// Get all news
app.get('/api/news', async (req, res) => {
    try {
        const news = await fetchNewsFromSources();
        res.json(news);
    } catch (error) {
        console.error('Error fetching news:', error);
        res.status(500).json({ error: 'Failed to fetch news', details: error.message });
    }
});

// Get sources
app.get('/api/sources', (req, res) => {
    res.json(sources);
});

// Add source
app.post('/api/sources', (req, res) => {
    const { name, url, type } = req.body;

    if (!name || !url) {
        return res.status(400).json({ error: 'Name and URL required' });
    }

    const colors = ['#FF6B35', '#00A86B', '#4A90E2', '#EA4335', '#F77737', '#00D4FF', '#9D4EDD'];
    const newSource = {
        id: Date.now(),
        name,
        url: url.startsWith('http') ? url : `https://${url}`,
        type: type || 'website',
        color: colors[sources.length % colors.length],
        active: true
    };

    sources.push(newSource);
    res.json(newSource);
});

// Update source
app.put('/api/sources/:id', (req, res) => {
    const { id } = req.params;
    const { active, name, url, type } = req.body;

    const source = sources.find(s => s.id === parseInt(id));
    if (!source) {
        return res.status(404).json({ error: 'Source not found' });
    }

    if (active !== undefined) source.active = active;
    if (name) source.name = name;
    if (url) source.url = url;
    if (type) source.type = type;

    res.json(source);
});

// Delete source
app.delete('/api/sources/:id', (req, res) => {
    const { id } = req.params;
    const index = sources.findIndex(s => s.id === parseInt(id));

    if (index === -1) {
        return res.status(404).json({ error: 'Source not found' });
    }

    const deleted = sources.splice(index, 1);
    res.json(deleted[0]);
});

// Get keywords
app.get('/api/keywords', (req, res) => {
    res.json(keywords);
});

// Add keyword
app.post('/api/keywords', (req, res) => {
    const { keyword, category } = req.body;

    if (!keyword || !category) {
        return res.status(400).json({ error: 'Keyword and category required' });
    }

    const newKeyword = {
        id: Date.now(),
        keyword,
        category
    };

    keywords.push(newKeyword);
    res.json(newKeyword);
});

// Delete keyword
app.delete('/api/keywords/:id', (req, res) => {
    const { id } = req.params;
    const index = keywords.findIndex(k => k.id === parseInt(id));

    if (index === -1) {
        return res.status(404).json({ error: 'Keyword not found' });
    }

    const deleted = keywords.splice(index, 1);
    res.json(deleted[0]);
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        sources: sources.filter(s => s.active).length,
        keywords: keywords.length
    });
});

// Serve static files
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`\n🚀 Pharma News Aggregator Server running on http://localhost:${PORT}`);
    console.log(`\n📡 Backend API available at http://localhost:${PORT}/api`);
    console.log(`\n✅ Sources configured: ${sources.filter(s => s.active).length}`);
    console.log(`📝 Keywords tracked: ${keywords.length}`);
    console.log(`\n🔄 News will auto-refresh from sources every 5 minutes\n`);
});

module.exports = app;