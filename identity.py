"""Optional Sign in with ChatGPT. Identity only. No account matching by email."""
import base64, hashlib, os, secrets
from urllib.parse import urlencode, urlsplit
import httpx, jwt
ISS='https://auth.openai.com'
CLIENT=os.getenv('OPENAI_CLIENT_ID','')
SECRET=os.getenv('OPENAI_CLIENT_SECRET','')
METHOD=os.getenv('OPENAI_CLIENT_AUTH','client_secret_basic' if SECRET else 'none')

def config():
    if METHOD not in ('client_secret_basic','client_secret_post','none') or bool(SECRET)!=(METHOD!='none'):
        raise ValueError('Check client authentication configuration')
    data=httpx.get(ISS+'/.well-known/openid-configuration',timeout=6).raise_for_status().json()
    if data['issuer']!=ISS or any(urlsplit(data[k])[:2]!=('https','auth.openai.com')
                                  for k in ('authorization_endpoint','token_endpoint','jwks_uri')):
        raise ValueError('Unexpected provider')
    return data

def begin(origin,state,nonce,verifier):
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
    params=dict(client_id=CLIENT,redirect_uri=origin+'/auth/openai/callback',response_type='code',
                scope='openid',state=state,nonce=nonce,code_challenge=challenge,code_challenge_method='S256')
    return config()['authorization_endpoint']+'?'+urlencode(params)

def finish(origin,code,nonce,verifier):
    d=config()
    body=dict(grant_type='authorization_code',code=code,redirect_uri=origin+'/auth/openai/callback',
              code_verifier=verifier,client_id=CLIENT)
    auth=None
    if METHOD=='client_secret_basic':
        auth=(CLIENT,SECRET)
    if METHOD=='client_secret_post':
        body['client_secret']=SECRET
    token=httpx.post(d['token_endpoint'],data=body,auth=auth,timeout=8).raise_for_status().json()['id_token']
    if not isinstance(token,str) or len(token)>65536: raise ValueError()
    head=jwt.get_unverified_header(token)
    if head.get('alg')!='RS256' or not isinstance(head.get('kid'),str) or not head['kid']: raise ValueError()
    keys=httpx.get(d['jwks_uri'],timeout=6).raise_for_status().json()['keys']
    matches=[k for k in keys if k.get('kid')==head['kid']]
    if len(matches)!=1: raise ValueError()
    k=matches[0]
    if k['kty']!='RSA' or k.get('use','sig')!='sig' or k.get('alg','RS256')!='RS256' or 'verify' not in k.get('key_ops',['verify']):
        raise ValueError()
    claims=jwt.decode(token,jwt.PyJWK(k).key,algorithms=['RS256'],issuer=ISS,audience=CLIENT,
                      options={'require':['iss','aud','sub','exp','iat','nonce']},leeway=5)
    if not secrets.compare_digest(claims['nonce'].encode(),nonce.encode()) or not claims['sub']: raise ValueError()
    if claims.get('azp',CLIENT)!=CLIENT or (isinstance(claims['aud'],list) and len(claims['aud'])>1 and 'azp' not in claims):
        raise ValueError()
    return hashlib.sha256((ISS+'\0'+CLIENT+'\0'+claims['sub']).encode()).hexdigest()
