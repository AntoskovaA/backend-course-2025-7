require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');
const { Pool } = require('pg');

const HOST = process.env.HOST || 'localhost';
const PORT = process.env.PORT || 3000;
const CACHE_DIR = process.env.CACHE_DIR || './cache_storage';

// Підключення до PostgreSQL
const pool = new Pool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
});

if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    console.log(`[System] Директорія кешу створена: ${CACHE_DIR}`);
} else {
    console.log(`[System] Використовується існуюча директорія кешу: ${CACHE_DIR}`);
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, CACHE_DIR),
    filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});

const upload = multer({ storage: storage });

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Swagger
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Inventory Service API',
      version: '1.0.0',
      description: 'Сервіс інвентаризації речей',
    },
    servers: [{ url: `http://${HOST}:${PORT}` }],
  },
  apis: ['./main.js'],
};
const swaggerSpec = swaggerJsdoc(swaggerOptions);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// HTML форми
app.get('/RegisterForm.html', (req, res) => {
    res.sendFile(path.resolve('RegisterForm.html'));
});

app.get('/SearchForm.html', (req, res) => {
    res.sendFile(path.resolve('SearchForm.html'));
});

/**
 * @swagger
 * /inventory:
 *   get:
 *     summary: Отримати список всіх інвентаризованих речей
 *     responses:
 *       200:
 *         description: Список речей у форматі JSON
 */
app.get('/inventory', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM inventory ORDER BY created_at DESC');
        const list = result.rows.map(item => ({
            ...item,
            photo_url: item.photo ? `http://${HOST}:${PORT}/inventory/${item.id}/photo` : null
        }));
        res.status(200).json(list);
    } catch (err) {
        console.error(err);
        res.status(500).send('Server Error');
    }
});

/**
 * @swagger
 * /inventory/{id}/photo:
 *   get:
 *     summary: Отримати фото речі за ID
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Зображення
 *         content:
 *           image/jpeg:
 *             schema:
 *               type: string
 *               format: binary
 *       404:
 *         description: Not Found
 */
// ⚠️ ВАЖЛИВО: цей роут МАЄ бути вище /inventory/:id
app.get('/inventory/:id/photo', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM inventory WHERE id = $1', [req.params.id]);
        const item = result.rows[0];
        if (!item || !item.photo) return res.status(404).send('Not Found');

        const filePath = path.resolve(CACHE_DIR, item.photo);
        res.setHeader('Content-Type', 'image/jpeg');
        res.sendFile(filePath);
    } catch (err) {
        console.error(err);
        res.status(500).send('Server Error');
    }
});

/**
 * @swagger
 * /inventory/{id}:
 *   get:
 *     summary: Отримати інформацію про річ за ID
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Інформація про річ
 *       404:
 *         description: Not Found
 */
app.get('/inventory/:id', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM inventory WHERE id = $1', [req.params.id]);
        const item = result.rows[0];
        if (!item) return res.status(404).send('Not Found');

        res.status(200).json({
            ...item,
            photo_url: item.photo ? `http://${HOST}:${PORT}/inventory/${item.id}/photo` : null
        });
    } catch (err) {
        console.error(err);
        res.status(500).send('Server Error');
    }
});

/**
 * @swagger
 * /register:
 *   post:
 *     summary: Зареєструвати нову річ
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - inventory_name
 *             properties:
 *               inventory_name:
 *                 type: string
 *               description:
 *                 type: string
 *               photo:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Річ створена
 *       400:
 *         description: Bad Request - імʼя не задано
 */
app.post('/register', upload.single('photo'), async (req, res) => {
    const { inventory_name, description } = req.body;

    if (!inventory_name) {
        return res.status(400).send('Bad Request: name is required');
    }

    try {
        const id = uuidv4();
        const photo = req.file ? req.file.filename : null;

        const result = await pool.query(
            'INSERT INTO inventory (id, name, description, photo) VALUES ($1, $2, $3, $4) RETURNING *',
            [id, inventory_name, description || '', photo]
        );

        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).send('Server Error');
    }
});

/**
 * @swagger
 * /search:
 *   post:
 *     summary: Пошук речі за ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/x-www-form-urlencoded:
 *           schema:
 *             type: object
 *             required:
 *               - id
 *             properties:
 *               id:
 *                 type: string
 *               has_photo:
 *                 type: string
 *                 enum: [true]
 *     responses:
 *       200:
 *         description: Знайдена річ
 *       404:
 *         description: Not Found
 */
app.post('/search', async (req, res) => {
    const { id, has_photo } = req.body;

    try {
        const result = await pool.query('SELECT * FROM inventory WHERE id = $1', [id]);
        const item = result.rows[0];

        if (!item) return res.status(404).send('Not Found');

        let response = { ...item };
        if (has_photo === 'true' && item.photo) {
            response.photo_url = `http://${HOST}:${PORT}/inventory/${item.id}/photo`;
        }

        res.status(200).json(response);
    } catch (err) {
        console.error(err);
        res.status(500).send('Server Error');
    }
});

/**
 * @swagger
 * /inventory/{id}:
 *   put:
 *     summary: Оновити назву або опис речі
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *     responses:
 *       200:
 *         description: Оновлено успішно
 *       404:
 *         description: Not Found
 */
app.put('/inventory/:id', async (req, res) => {
    const { name, description } = req.body;

    try {
        const current = await pool.query('SELECT * FROM inventory WHERE id = $1', [req.params.id]);
        if (current.rows.length === 0) return res.status(404).send('Not Found');

        const updatedName = name || current.rows[0].name;
        const updatedDesc = description || current.rows[0].description;

        const result = await pool.query(
            'UPDATE inventory SET name = $1, description = $2 WHERE id = $3 RETURNING *',
            [updatedName, updatedDesc, req.params.id]
        );

        res.status(200).json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).send('Server Error');
    }
});

/**
 * @swagger
 * /inventory/{id}/photo:
 *   put:
 *     summary: Оновити фото речі
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - photo
 *             properties:
 *               photo:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: Фото оновлено
 *       400:
 *         description: Bad Request - файл не завантажено
 *       404:
 *         description: Not Found
 */
app.put('/inventory/:id/photo', upload.single('photo'), async (req, res) => {
    if (!req.file) return res.status(400).send('Bad Request: photo file is required');

    try {
        const result = await pool.query(
            'UPDATE inventory SET photo = $1 WHERE id = $2 RETURNING *',
            [req.file.filename, req.params.id]
        );

        if (result.rows.length === 0) return res.status(404).send('Not Found');

        res.status(200).json({
            message: 'Photo updated successfully',
            photo_url: `http://${HOST}:${PORT}/inventory/${result.rows[0].id}/photo`
        });
    } catch (err) {
        console.error(err);
        res.status(500).send('Server Error');
    }
});

/**
 * @swagger
 * /inventory/{id}:
 *   delete:
 *     summary: Видалити річ зі списку
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Видалено успішно
 *       404:
 *         description: Not Found
 */
app.delete('/inventory/:id', async (req, res) => {
    try {
        const result = await pool.query('DELETE FROM inventory WHERE id = $1 RETURNING *', [req.params.id]);
        if (result.rows.length === 0) return res.status(404).send('Not Found');

        res.status(200).send('Deleted successfully');
    } catch (err) {
        console.error(err);
        res.status(500).send('Server Error');
    }
});

app.use((req, res) => {
    res.status(405).send('Method Not Allowed');
});

app.listen(PORT, () => {
    console.log(`
    Сервер запущено!
    Адреса: http://${HOST}:${PORT}
    Кеш: ${path.resolve(CACHE_DIR)}
    Swagger: http://${HOST}:${PORT}/api-docs
    `);
});
//ojj