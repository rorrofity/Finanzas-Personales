jest.mock('../../config/database',()=>({query:jest.fn(),pool:{connect:jest.fn()}}));
jest.mock('../../models/SpaceMember',()=>({findMembership:jest.fn()}));
jest.mock('../../services/fintocBankBalanceService',()=>({getBankBalance:jest.fn(),refreshBalance:jest.fn()}));
jest.mock('../../controllers/fintocDailyController',()=>jest.requireActual('../../controllers/fintocDailyController').createFintocDailyController({getService:()=>mockDaily}));
jest.mock('../../controllers/financialHealthController',()=>Object.fromEntries(['getSummary','getAlerts','dismissAlert','markAlertRead'].map(key=>[key,jest.fn((req,res)=>res.json({ok:true}))])));
const mockDaily={getDailyStatus:jest.fn(),getReview:jest.fn(),run:jest.fn()};
const db=require('../../config/database'),membership=require('../../models/SpaceMember'),bank=require('../../services/fintocBankBalanceService');
const {generateToken}=require('../../middleware/auth');const fintoc=require('../fintocRoutes'),health=require('../financialHealthRoutes');
const checking = require('../checkingRoutes');
const {createCardStatementRouter}=require('../cardStatementRoutes');const {createCardStatementController}=require('../../controllers/cardStatementController');const healthController=require('../../controllers/financialHealthController');
const originalEnv={...process.env};
beforeEach(()=>{jest.clearAllMocks();process.env.JWT_SECRET='household-fixture-secret';process.env.FINTOC_OWNER_USER_ID='owner';membership.findMembership.mockResolvedValue({can_edit:false,can_delete:false});bank.getBankBalance.mockResolvedValue({provider:'fintoc',state:'available',available:'123',current:'456'});mockDaily.getDailyStatus.mockResolvedValue({state:'current',schedule:'07:00'});mockDaily.getReview.mockResolvedValue({items:[{externalId:'mov_private-bank-id',date:'2026-10-31',description:'Fixture purchase',type:'gasto',amount:'123',status:'confirmed',reason:'initial_unmatched',candidateCount:0,accountId:'PRIVATE-account',linkToken:'PRIVATE-link'}],total:1,limit:20,offset:0});});
afterAll(()=>{process.env=originalEnv});
async function request(router,path,{actor='member',owner='owner',method='GET'}={}) {const headers={};if(actor)headers.authorization='Bearer '+generateToken(actor);if(owner)headers['x-space-owner']=owner;const req={method,url:path,originalUrl:path,baseUrl:'',headers,header:name=>headers[name.toLowerCase()],query:Object.fromEntries(new URL(path,'http://fixture').searchParams),body:{}};const res={statusCode:200,headers:{}};res.status=code=>(res.statusCode=code,res);res.setHeader=(name,value)=>(res.headers[name.toLowerCase()]=value,res);res.set=res.setHeader;await new Promise((resolve,reject)=>{res.json=data=>(res.data=data,resolve(),res);res.end=()=>resolve();router.handle(req,res,error=>error?reject(error):(res.statusCode=404,resolve()))});return res;}
test.each(['/bank-balance','/daily-status','/review?limit=20&offset=0'])('readonly member reads saved Fintoc data %s for the resolved household owner',async path=>{const res=await request(fintoc,path);expect(res.statusCode).toBe(200);expect(res.headers['cache-control']).toBe('no-store');expect(mockDaily.run).not.toHaveBeenCalled();expect(db.query).not.toHaveBeenCalled();if(path==='/bank-balance')expect(bank.getBankBalance).toHaveBeenCalledWith('owner');if(path==='/daily-status')expect(mockDaily.getDailyStatus).toHaveBeenCalledWith('owner');if(path.startsWith('/review'))expect(mockDaily.getReview).toHaveBeenCalledWith('owner',{limit:'20',offset:'0'});});
test.each(['/bank-balance','/daily-status','/review'])('revoked or unrelated member cannot read saved bank data %s',async path=>{membership.findMembership.mockResolvedValue(null);expect((await request(fintoc,path)).statusCode).toBe(403);expect(bank.getBankBalance).not.toHaveBeenCalled();expect(mockDaily.getDailyStatus).not.toHaveBeenCalled();expect(mockDaily.getReview).not.toHaveBeenCalled();});
test.each(['/status','/preview?year=2026&month=10'])('provider connection endpoint %s remains owner-only',async path=>{expect((await request(fintoc,path)).statusCode).toBe(403);});
test('shared review hides provider identifiers and unrecognized metadata',async()=>{const res=await request(fintoc,'/review');expect(res.statusCode).toBe(200);const text=JSON.stringify(res.data);expect(text).not.toContain('mov_private-bank-id');expect(text).not.toContain('PRIVATE');expect(res.data.items[0]).toMatchObject({description:'Fixture purchase',amount:'123',externalId:expect.any(String)});});
test('saved reads reject an unconfigured household even with membership',async()=>{expect((await request(fintoc,'/bank-balance',{owner:'different-owner'})).statusCode).toBe(403);expect(bank.getBankBalance).not.toHaveBeenCalled();});
test.each(['/alerts/fixture/read','/alerts/fixture/dismiss'])('readonly household member cannot mutate alert state %s',async path=>{const res=await request(health,path,{method:'PUT'});expect(res.statusCode).toBe(403);expect(healthController.dismissAlert).not.toHaveBeenCalled();expect(healthController.markAlertRead).not.toHaveBeenCalled();});
test('member with edit permission can mark alerts read',async()=>{membership.findMembership.mockResolvedValue({can_edit:true,can_delete:false});expect((await request(health,'/alerts/fixture/read',{method:'PUT'})).statusCode).toBe(200);expect(healthController.markAlertRead).toHaveBeenCalledTimes(1);});
test.each(['/?year=2026&month=11','/fixture-run'])('readonly member can inspect saved statement %s without ingestion',async path=>{const service={list:jest.fn().mockResolvedValue({items:[]}),detail:jest.fn().mockResolvedValue({id:'fixture-run'}),ingest:jest.fn()};const router=createCardStatementRouter({env:{CARD_STATEMENTS_OWNER_USER_ID:'owner'},controller:createCardStatementController({getService:()=>service})});const res=await request(router,path);expect(res.statusCode).toBe(200);expect(res.headers['cache-control']).toBe('no-store');expect(service.ingest).not.toHaveBeenCalled();if(path.startsWith('/?'))expect(service.list).toHaveBeenCalledWith('owner',{year:'2026',month:'11'});else expect(service.detail).toHaveBeenCalledWith('owner','fixture-run');});
test('revoked member cannot read statement evidence',async()=>{membership.findMembership.mockResolvedValue(null);const service={list:jest.fn()};const router=createCardStatementRouter({env:{CARD_STATEMENTS_OWNER_USER_ID:'owner'},controller:createCardStatementController({getService:()=>service})});expect((await request(router,'/?year=2026&month=11')).statusCode).toBe(403);expect(service.list).not.toHaveBeenCalled();});

test('solo el titular puede actualizar el saldo mediante una operación explícita', async () => {
  membership.findMembership.mockResolvedValue({ can_edit: true, can_delete: true });
  const path = '/refresh-bank-balance';
  expect((await request(checking, path, { method: 'POST' })).statusCode).toBe(403);
  expect(bank.refreshBalance).not.toHaveBeenCalled();

  bank.refreshBalance.mockResolvedValue({ state: 'available', freshness: 'stale', available: '123' });
  const response = await request(checking, path, { actor: 'owner', method: 'POST' });
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.data).toEqual({ state: 'available', freshness: 'stale' });
  expect(bank.refreshBalance).toHaveBeenCalledWith('owner');
});
