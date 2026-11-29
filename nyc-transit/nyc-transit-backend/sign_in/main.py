import uvicorn
import pyrebase
import os
from fastapi import FastAPI
from models import SignUpSchema, LoginSchema
from fastapi.responses import JSONResponse
from fastapi.exceptions import HTTPException
from fastapi.requests import Request
from dotenv import load_dotenv

load_dotenv()

FIREBASE_API_KEY = os.getenv("/Users/haala/metro-sync/nyc-transit/nyc-transit-backend/.env")

app = FastAPI(
    description="NYC Transit Backend API and firebase authentication ",
    title="Firebase auth",
    docs_url = "/docs"
)

import firebase_admin
from firebase_admin import credentials, auth

if not firebase_admin._apps:
    cred = credentials.Certificate("/Users/haala/metro-sync/nyc-transit/nyc-transit-backend/sign_in/serviceAccountKey.json")
    firebase_admin.initialize_app(cred)


firebaseConfig = {
    "apiKey": FIREBASE_API_KEY,
    "authDomain": "metro-sync-f6659.firebaseapp.com",
    "projectId": "metro-sync-f6659",
    "storageBucket": "metro-sync-f6659.firebasestorage.app",
    "messagingSenderId": "835395934289",
    "appId": "1:835395934289:web:da115f64a1d268c8438070",
    "measurementId": "G-RX9ZE906BQ",
    "databaseURL": "https://metro-sync-f6659-default-rtdb.firebaseio.com/"
}

firebase = pyrebase.initialize_app(firebaseConfig)

@app.post("/signup")
async def create_an_account(user_data: SignUpSchema):
    email = user_data.email
    password = user_data.password

    try:
        user = auth.create_user(
            email = email,
            password = password
        )

        return JSONResponse(content={"message":f"User account created successfuly for user {user.uid}"},
                                     status_code=201)

    except auth.EmailAlreadyExistsError:
        raise HTTPException(
            status_code=400,
            detail=f"Accoiunt already created for the email {email}"

        )

@app.post('/login')
async def create_access_token(user_data: LoginSchema):
    email = user_data.email
    password = user_data.password

    try: 
        user = firebase().auth().sign_in_with_email_and_password(
            email = email, 
            password = password
            )

        token = user['idToken']

        return JSONResponse(
            content={"token": token}, 
            status_code=200
            )

    except:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid credentials"
        )
    

@app.post('/ping')  
async def validate_token(request:Request):
    headers = request.headers
    jwt = headers.get('authorization')

    user = auth.verify_id_token(jwt) 

    return user.user_id
    

if __name__ == "__main__":
    uvicorn.run("main:app", reload = True)