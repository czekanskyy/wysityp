import re,sys,collections
L=[l.rstrip('\n') for l in open(sys.argv[1],encoding='utf-8',errors='replace') if re.match(r'^\w+\+\w+( \d| between)?( bare)?: ',l)]
rules=collections.defaultdict(list)
for l in L:
    note,broken=l.split(': ',1)
    rules[broken.split()[0]].append((note,broken))
for k,v in sorted(rules.items()):
    notes={n for n,_ in v}
    fr=collections.Counter()
    for n in notes:
        for x in n.split()[0].split('+'): fr[x]+=1
    print('rule',k,len(v),'notes',len(notes),fr.most_common(10))
    for n,b in v[:: max(1,len(v)//6)][:6]: print('     ',n,'|',b[:170])
