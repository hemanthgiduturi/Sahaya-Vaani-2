FROM nginx:alpine

# Remove default Nginx welcome page so port 3000 always serves Sahaya Vaani
RUN rm -rf /usr/share/nginx/html/*

# Copy application files
COPY index.html /usr/share/nginx/html/
COPY styles.css /usr/share/nginx/html/
COPY app.js /usr/share/nginx/html/
COPY voice.js /usr/share/nginx/html/
COPY civic-engine.js /usr/share/nginx/html/
COPY grievance.js /usr/share/nginx/html/
COPY services.json /usr/share/nginx/html/

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
