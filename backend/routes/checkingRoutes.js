const express = require('express');
const multer = require('multer');
const { auth } = require('../middleware/auth');
const { getBalance, setBalance, list, summary, globalBalance, statementBalance, create, update, remove, importFile } = require('../controllers/checkingController');
const { refreshBankBalance } = require('../controllers/fintocBankBalanceController');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const { resolveSpace } = require('../middleware/resolveSpace');
const { requireEdit, requireDelete, requireOwner } = require('../middleware/requirePermission');

router.use(auth);
router.use(resolveSpace);

router.get('/balance', getBalance);
router.put('/balance', requireEdit, setBalance);
router.get('/global-balance', globalBalance);
router.get('/statement-balance', statementBalance);
router.get('/', list);
router.get('/summary', summary);
router.post('/', requireEdit, create);
router.put('/:id', requireEdit, update);
router.delete('/:id', requireDelete, remove);
router.post('/import-file', requireEdit, upload.single('file'), importFile);
router.post('/refresh-bank-balance', requireOwner, refreshBankBalance);

module.exports = router;
