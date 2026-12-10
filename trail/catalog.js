export const routes = {
  fern: {
    title:'蕨溪环道',limit:12,age:8,checkpoints:['入场台','归还台'],
    briefing:'只在开放时段内沿标示区域活动。身体不适时及时返场，现场核验归还。',
    slots:[{ id:'early',start:480,end:600,last:540 },{ id:'late',start:660,end:810,last:720 }],
  },
  ridge: {
    title:'青石观景道',limit:8,age:12,checkpoints:['入场台','归还台'],
    briefing:'提前确认身体状态与团队成员。遇天气或现场提示，应依工作人员指引折返。',
    slots:[{ id:'early',start:510,end:660,last:570 },{ id:'late',start:720,end:870,last:780 }],
  },
  grove: {
    title:'林荫短环',limit:16,age:5,checkpoints:['入场台','归还台'],
    briefing:'团体成员一起办理，归还时确认所有成员已安全离场。',
    slots:[{ id:'early',start:480,end:570,last:525 },{ id:'late',start:630,end:750,last:690 }],
  },
};
export const labels={ held:'预约有效',inside:'在途',returned:'已归还',cancelled:'已取消',expired:'预约过期',placed:'已获安置' };
export const offerLabels={ pending:'候选待确认',accepted:'已接受',declined:'已婉拒',withdrawn:'已撤回',void:'已失效' };
export function schedule() {
  return Object.entries(routes).map(([id,route]) => ({
    id,title:route.title,limit:route.limit,age:route.age,slots:route.slots,
  }));
}
export function slotOf(route,slot) {
  return routes[route]?.slots.find(row => row.id === slot);
}
