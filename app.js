import express from 'express';
import bodyParser from 'body-parser';
import { Vonage } from '@vonage/server-sdk';
import dotenv from 'dotenv';
import { readFileSync } from 'fs';

dotenv.config();

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Initialize Vonage client
const vonage = new Vonage({
  apiKey: process.env.VONAGE_API_KEY,
  apiSecret: process.env.VONAGE_API_SECRET,
  applicationId: process.env.VONAGE_APPLICATION_ID,
  privateKey: readFileSync(process.env.VONAGE_PRIVATE_KEY_PATH)
});

// Store for tracking calls (in production, use a database)
const callTracker = new Map();

// Webhook endpoint for inbound SMS
app.post('/webhooks/inbound-sms', async (req, res) => {
  console.log('Received inbound SMS:', req.body);

  const { from, to, text, messageId } = req.body;

  if (!from || !text) {
    console.error('Missing required SMS data');
    return res.status(400).send('Bad Request');
  }

  console.log(`SMS from ${from} to ${to}: ${text}`);

  try {
    // Make outbound call to the SMS sender
    await makeOutboundCall(from, text);
    res.status(200).send('OK');
  } catch (error) {
    console.error('Error processing SMS:', error);
    res.status(500).send('Internal Server Error');
  }
});

// Function to make outbound call
async function makeOutboundCall(toNumber, originalMessage) {
  const callId = `call_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  // Store the original message for use in the call
  callTracker.set(callId, {
    originalMessage,
    toNumber,
    timestamp: new Date()
  });

  const ncco = [
    {
      action: 'talk',
      text: `Hi, this is Vonage motors calling to confirm your service appointment for your McLaren MCL38 on Saturday, February 7th at 9 AM. If you need to cancel or reschedule your appointment, please give us a call back at  4 0 8.   6 9 4.  3 5 5 7 . We look forward to seeing you then! Thank you, goodbye`,
      "language": "en-US",
      "style": 2,
      bargeIn: false
    }
  ];

  try {
    const response = await vonage.voice.createOutboundCall({
      to: [{
        type: 'phone',
        number: toNumber
      }],
      from: {
        type: 'phone',
        number: process.env.VONAGE_VOICE_NUMBER
      },
      ncco: ncco,
      eventUrl: [`${getBaseUrl()}/webhooks/call-events`]
    });

    console.log(`Outbound call initiated to ${toNumber}:`, response);
    return response;
  } catch (error) {
    console.error('Error making outbound call:', error);
    throw error;
  }
}

// Webhook endpoint for call events
app.post('/webhooks/call-events', (req, res) => {
  console.log('Call event received:', req.body);

  const { status, uuid, conversation_uuid } = req.body;

  // Log different call statuses
  switch (status) {
    case 'started':
      console.log(`Call ${uuid} started`);
      break;
    case 'ringing':
      console.log(`Call ${uuid} is ringing`);
      break;
    case 'answered':
      console.log(`Call ${uuid} was answered`);
      break;
    case 'completed':
      console.log(`Call ${uuid} completed`);
      break;
    case 'failed':
      console.log(`Call ${uuid} failed`);
      break;
    default:
      console.log(`Call ${uuid} status: ${status}`);
  }

  res.status(200).send('OK');
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    service: 'vonage-sms-to-call'
  });
});

// Helper function to get base URL
function getBaseUrl() {
  // In production, this should be your actual domain
  return process.env.BASE_URL || `http://localhost:${port}`;
}

// Error handling middleware
app.use((error, req, res, next) => {
  console.error('Unhandled error:', error);
  res.status(500).json({ error: 'Internal server error' });
});

// Start the server
app.listen(port, () => {
  console.log(`Server running on port ${port}`);
  console.log(`SMS webhook URL: ${getBaseUrl()}/webhooks/inbound-sms`);
  console.log(`Call events webhook URL: ${getBaseUrl()}/webhooks/call-events`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully');
  process.exit(0);
});