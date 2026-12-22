"""Contrastive encoder and deterministic sampling from the final experiment."""
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F
torch.set_num_threads(1)
torch.backends.mkldnn.enabled=False
torch.use_deterministic_algorithms(True)
seeds=[7,17,27,37,47]
def input_data(v,pre):
    delta=np.diff(v,axis=1)
    scale=np.sqrt((delta[pre]**2).mean())
    return torch.tensor(delta/scale,dtype=torch.float),float(scale)
class Small(nn.Module):
    def __init__(self):
        super().__init__()
        self.enc=nn.Sequential(nn.Conv1d(3,12,3,padding=1),nn.GELU(),nn.Conv1d(12,8,3,padding=1),nn.GELU())
        self.recover=nn.Conv1d(8,1,1)
        self.project=nn.Sequential(nn.Linear(16,16),nn.GELU(),nn.Linear(16,8))
        self.logit=nn.Linear(16,1)
    def encode(self,x,hide=None):
        if hide is None:hide=torch.zeros_like(x)
        a=x*(1-hide)
        return self.enc(torch.stack([a,a.abs(),hide],dim=1))
    def forward(self,x):
        h=self.encode(x)
        return torch.cat([h[:,:,:-2].mean(-1),h[:,:,-2:].mean(-1)],dim=1)
    def masked(self,x,m):return self.recover(self.encode(x,m)).squeeze(1)
def augment(x):
    return x*(1+.08*torch.randn(len(x),1))+.04*torch.randn_like(x)
def conloss(net,x):
    a=F.normalize(net.project(net(augment(x))),dim=-1)
    b1=F.normalize(net.project(net(augment(x))),dim=-1)
    sim=a@b1.T/.18
    ix=torch.arange(len(x))
    return .5*(F.cross_entropy(sim,ix)+F.cross_entropy(sim.T,ix))
def schedule(pre,seed,steps,unit):
    rng=np.random.default_rng(seed)
    tracks=[np.flatnonzero(pre&(unit==u))for u in np.unique(unit[pre])]
    # One window per source and update; cycling includes every permitted window.
    plan=np.array([np.concatenate([rng.permutation(ix)for _ in range(steps//len(ix)+1)])[:steps]for ix in tracks]).T
    assert np.array_equal(np.unique(plan),np.flatnonzero(pre))
    return plan
def train(x,pre,seed,mode,unit,steps=120,permute=False):
    torch.manual_seed(seed)
    net=Small()
    if mode=='random':return net,{}
    plan=schedule(pre,seed,steps,unit)
    if permute:
        rng=np.random.default_rng(91+seed)
        x=x.gather(1,torch.tensor(rng.random(x.shape).argsort(1)))
    opt=torch.optim.AdamW(net.parameters(),lr=.006,weight_decay=.01)
    hist=[]
    for j,ix in enumerate(plan):
        a=x[ix];n,d=a.shape
        if mode=='mask':
            m=F.one_hot(torch.randint(d,(n,)),d).float()
            loss=(((net.masked(a,m)-a)*m)**2).sum()/n
        else:loss=conloss(net,a)
        opt.zero_grad();loss.backward();opt.step();hist.append(loss.item())
    return net,dict(start=np.mean(hist[:10]),end=np.mean(hist[-10:]),nwindows=len(np.unique(plan)),steps=steps)
