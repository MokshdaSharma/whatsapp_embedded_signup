require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const path = require('path');

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Configuration
const FB_APP_ID = process.env.FB_APP_ID;
const FB_APP_SECRET = process.env.FB_APP_SECRET;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'my_verify_token_123';
const PORT = process.env.PORT || 3000;

// Serve frontend
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Exchange authorization code for access token
app.post('/api/whatsapp/exchange-token', async (req, res) => {
    const { code } = req.body;
    
    console.log('Received authorization code:', code.substring(0, 20) + '...');
    
    try {
        // Step 1: Exchange code for access token
        const tokenResponse = await axios.get('https://graph.facebook.com/v18.0/oauth/access_token', {
            params: {
                client_id: FB_APP_ID,
                client_secret: FB_APP_SECRET,
                code: code
            }
        });
        
        const accessToken = tokenResponse.data.access_token;
        console.log('✓ Access token obtained');
        
        // Step 2: Get user's business accounts
        const meResponse = await axios.get('https://graph.facebook.com/v18.0/me', {
            params: {
                fields: 'id,name',
                access_token: accessToken
            }
        });
        
        const userId = meResponse.data.id;
        console.log('✓ User ID:', userId);
        
        // Step 3: Get businesses owned by user
        const businessesResponse = await axios.get(
            `https://graph.facebook.com/v18.0/${userId}/businesses`,
            {
                params: {
                    access_token: accessToken
                }
            }
        );
        
        if (!businessesResponse.data.data || businessesResponse.data.data.length === 0) {
            throw new Error('No businesses found for this user');
        }
        
        const businessId = businessesResponse.data.data[0].id;
        console.log('✓ Business ID:', businessId);
        
        // Step 4: Get WABA (WhatsApp Business Account) details
        const wabaResponse = await axios.get(
            `https://graph.facebook.com/v18.0/${businessId}/client_whatsapp_business_accounts`,
            {
                params: {
                    access_token: accessToken
                }
            }
        );
        
        if (!wabaResponse.data.data || wabaResponse.data.data.length === 0) {
            throw new Error('No WhatsApp Business Account found for this business');
        }
        
        const wabaId = wabaResponse.data.data[0].id;
        const wabaName = wabaResponse.data.data[0].name || 'N/A';
        console.log('✓ WABA ID:', wabaId);
        console.log('✓ WABA Name:', wabaName);
        
        // Step 5: Get phone numbers associated with WABA
        const phoneResponse = await axios.get(
            `https://graph.facebook.com/v18.0/${wabaId}/phone_numbers`,
            {
                params: {
                    access_token: accessToken
                }
            }
        );
        
        const phoneNumbers = phoneResponse.data.data;
        console.log('✓ Phone numbers retrieved:', phoneNumbers.length);
        
        // Prepare response data
        const wabaDetails = {
            businessId,
            wabaId,
            wabaName,
            phoneNumbers: phoneNumbers.map(phone => ({
                id: phone.id,
                display_phone_number: phone.display_phone_number,
                verified_name: phone.verified_name,
                quality_rating: phone.quality_rating,
                code_verification_status: phone.code_verification_status
            })),
            accessToken: accessToken // In production, encrypt this before storing!
        };
        
        console.log('\n========== WABA SETUP COMPLETE ==========');
        console.log('Save this information in your database:');
        console.log(JSON.stringify(wabaDetails, null, 2));
        console.log('=========================================\n');
        
        // TODO: Store in your database
        // await storeWABAInDatabase(wabaDetails);
        
        res.json({ 
            success: true, 
            message: 'WhatsApp Business Account connected successfully!',
            data: wabaDetails 
        });
        
    } catch (error) {
        console.error('❌ Error:', error.response?.data || error.message);
        res.status(500).json({ 
            success: false,
            error: error.response?.data?.error?.message || error.message,
            details: error.response?.data 
        });
    }
});

// Webhook verification endpoint (GET)
app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    
    console.log('Webhook verification request received');
    console.log('Mode:', mode);
    console.log('Token:', token);
    
    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
        console.log('✓ Webhook verified successfully');
        res.status(200).send(challenge);
    } else {
        console.log('❌ Webhook verification failed');
        res.sendStatus(403);
    }
});

// Webhook endpoint to receive messages (POST)
app.post('/webhook', (req, res) => {
    const body = req.body;
    
    console.log('\n========== WEBHOOK RECEIVED ==========');
    console.log(JSON.stringify(body, null, 2));
    console.log('======================================\n');
    
    if (body.object === 'whatsapp_business_account') {
        body.entry.forEach(entry => {
            entry.changes.forEach(change => {
                if (change.field === 'messages') {
                    const messages = change.value.messages;
                    if (messages) {
                        messages.forEach(message => {
                            console.log('📱 New message received:');
                            console.log('From:', message.from);
                            console.log('Message:', message.text?.body || message.type);
                            
                            // TODO: Process the message
                            // handleIncomingMessage(message, change.value);
                        });
                    }
                }
            });
        });
        
        res.sendStatus(200);
    } else {
        res.sendStatus(404);
    }
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ 
        status: 'OK', 
        message: 'WhatsApp Embedded Signup Server is running',
        timestamp: new Date().toISOString()
    });
});

// Start server
app.listen(PORT, () => {
    console.log('\n========================================');
    console.log('🚀 Server running on http://localhost:' + PORT);
    console.log('========================================');
    console.log('Configuration:');
    console.log('- FB App ID:', FB_APP_ID ? '✓ Set' : '❌ Missing');
    console.log('- FB App Secret:', FB_APP_SECRET ? '✓ Set' : '❌ Missing');
    console.log('- Verify Token:', VERIFY_TOKEN);
    console.log('========================================\n');
    console.log('📝 Next steps:');
    console.log('1. Open http://localhost:' + PORT + ' in your browser');
    console.log('2. Enter your App ID and Configuration ID');
    console.log('3. Click "Connect WhatsApp Business"');
    console.log('========================================\n');
});